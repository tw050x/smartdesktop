// The trackpad's scroll phases, from macOS, for the pages in the family's windows (the user's
// choice, 2026-11-28, SmartDesktop's first; every app's own windows since 2026-12-02): a page sees only a stream of scrolls, and can't tell the user's fingers from
// the trackpad coasting on after they lift, so its rubber banding guessed, and stuck or juddered
// (@smartdesktop/ui's renderer/rubber-band.js). macOS says, on each scroll event: `phase`, the
// fingers (began, or may begin: on the trackpad; ended or cancelled: lifted), and `momentumPhase`,
// the coast (began, ended). This watches the app's own scroll events (a local monitor: only this
// app's, and only to read them, each passed on unchanged) and calls back with the state each
// time it changes: { fingers, coasting }. A mouse wheel has no phases, and changes nothing.
//
// Built into each app by @smartdesktop/ui's scripts/build-native.mjs with Node-API (stable across Node
// and Electron versions), for Apple silicon and Intel in one file; loaded by main/scroll-phase.js.
#import <AppKit/AppKit.h>
#include <node_api.h>
#include <stdlib.h>

typedef struct {
  bool fingers;
  bool coasting;
} PhaseState;

static napi_threadsafe_function changed = NULL;
static id monitor = nil;
static bool fingers = false;
static bool coasting = false;

// On Node's thread: the callback, given { fingers, coasting }.
static void CallJs(napi_env env, napi_value callback, void *context, void *data) {
  PhaseState *state = (PhaseState *)data;
  if (env != NULL && callback != NULL) {
    napi_value value, flag, undefined;
    napi_create_object(env, &value);
    napi_get_boolean(env, state->fingers, &flag);
    napi_set_named_property(env, value, "fingers", flag);
    napi_get_boolean(env, state->coasting, &flag);
    napi_set_named_property(env, value, "coasting", flag);
    napi_get_undefined(env, &undefined);
    napi_call_function(env, undefined, callback, 1, &value, NULL);
  }
  free(state);
}

// start(callback): watching, the callback hearing each change.
static napi_value Start(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1];
  napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
  if (monitor != nil || argc < 1) return NULL;
  napi_value name;
  napi_create_string_utf8(env, "scrollPhase", NAPI_AUTO_LENGTH, &name);
  if (napi_create_threadsafe_function(env, argv[0], NULL, name, 0, 1, NULL, NULL, NULL, CallJs, &changed) != napi_ok) return NULL;
  // (It doesn't keep the app running.)
  napi_unref_threadsafe_function(env, changed);
  monitor = [NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskScrollWheel handler:^NSEvent *(NSEvent *event) {
    NSEventPhase phase = event.phase;
    NSEventPhase momentum = event.momentumPhase;
    bool nowFingers = fingers;
    bool nowCoasting = coasting;
    if (phase & (NSEventPhaseBegan | NSEventPhaseMayBegin)) {
      nowFingers = true;
      nowCoasting = false;
    } else if (phase & (NSEventPhaseEnded | NSEventPhaseCancelled)) {
      nowFingers = false;
    }
    if (momentum & NSEventPhaseBegan) {
      nowCoasting = true;
      nowFingers = false;
    } else if (momentum & (NSEventPhaseEnded | NSEventPhaseCancelled)) {
      nowCoasting = false;
    }
    if (nowFingers != fingers || nowCoasting != coasting) {
      fingers = nowFingers;
      coasting = nowCoasting;
      PhaseState *state = (PhaseState *)malloc(sizeof(PhaseState));
      state->fingers = fingers;
      state->coasting = coasting;
      if (napi_call_threadsafe_function(changed, state, napi_tsfn_nonblocking) != napi_ok) free(state);
    }
    return event;
  }];
  return NULL;
}

// stop(): no longer watching.
static napi_value Stop(napi_env env, napi_callback_info info) {
  if (monitor != nil) {
    [NSEvent removeMonitor:monitor];
    monitor = nil;
  }
  if (changed != NULL) {
    napi_release_threadsafe_function(changed, napi_tsfn_release);
    changed = NULL;
  }
  return NULL;
}

NAPI_MODULE_INIT() {
  napi_value fn;
  napi_create_function(env, "start", NAPI_AUTO_LENGTH, Start, NULL, &fn);
  napi_set_named_property(env, exports, "start", fn);
  napi_create_function(env, "stop", NAPI_AUTO_LENGTH, Stop, NULL, &fn);
  napi_set_named_property(env, exports, "stop", fn);
  return exports;
}
