import '@openp41ge/ui/renderer/top-bar.css';
import { startTopBar } from '@openp41ge/ui/renderer/top-bar.js';

// An app window's own page: its top bar (@openp41ge/ui's top-bar.js), above the other apps' tabs.
startTopBar(window.openp41ge);
