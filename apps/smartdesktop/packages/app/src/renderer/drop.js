import { startFileDrop } from '@smartdesktop/ui/renderer/file-drop.js';

// Laid over an app window while a file is dragged over it, offering it to the apps that take it
// (@smartdesktop/ui's renderer/file-drop.js).
startFileDrop(window.smartdesktopDrop);
