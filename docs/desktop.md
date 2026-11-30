# Desktop delivery proposal

The web dashboard and its Node.js loopback server remain the core. The desktop launcher should reuse the same data and settings without embedding a second collector or introducing a privileged server.

| Approach | Benefits | Trade-offs |
| --- | --- | --- |
| Tauri 2 | System webview, multiplatform tray, notification and autostart plugins | Requires Rust tooling, platform webview dependencies, signed bundles, and distribution of the Node server as a sidecar or system requirement |
| Electron | A single JavaScript stack and documented tray and notification APIs | Bundles a Chromium runtime and Node.js, requires packaging and updates, and adds a second privileged application surface |
| Native Windows launcher | Uses built-in Windows Forms and PowerShell, with no bundled browser framework or new JS dependencies | Native launcher is Windows-only. The web dashboard remains usable on Linux and macOS. |

For v0.4.0, ship the native Windows launcher alongside the web dashboard. The launcher will use the existing loopback service, open a compact local window, and offer an explicit per-user start-at-sign-in toggle. Native notifications will be opt-in. The standalone version will keep working with Node.js and a browser.

Consider Tauri later if there is demand for signed, multiplatform desktop packages. Evaluate sidecar updates and platform permissions before introducing a second distribution runtime.

[Tauri tray](https://v2.tauri.app/learn/system-tray/) · [Tauri sidecars](https://v2.tauri.app/develop/sidecar/) · [Electron tray](https://www.electronjs.org/docs/latest/api/tray) · [Windows Forms NotifyIcon](https://learn.microsoft.com/en-us/dotnet/api/system.windows.forms.notifyicon)
