# Notification delivery

Open **Settings → Notifications** and save the dashboard preferences to configure a low-quota threshold, reset lead time, credit-expiry lead time, and stale-data age. Each threshold can be turned off. A quota-reset alert describes an upcoming reset recorded in a recent provider snapshot. It does not verify the reset after it happens. Credit alerts require an explicit expiry and positive credits. Stale-data alerts refer to the date of the last local record, which can reflect inactivity.

## Windows native notifications

Enable Windows native notifications in settings and run `start-desktop.cmd`. It uses the current user's Windows notification area. OS notification policies and Focus Assist may suppress delivery. Double-click the tray icon to open the compact panel. Right-click for the full dashboard, the optional **Launch at sign-in** setting, or **Exit**. Demo mode never sends native notifications.

## Optional Telegram sidecar

Telegram is the only feature that sends summaries to an external service. It is off unless you start the sidecar. Use a dedicated bot, and allow only accounts you control or intend to share data with. The bridge sends summaries of local provider status, token totals, quotas, pseudonymous projects, or alerts to Telegram. Telegram processes and stores messages according to its policies.

1. Create a bot with the official BotFather. Use the numeric sender ID from a private conversation with your bot as an allowlisted user. You can obtain it from `message.from.id` using the official Bot API's `getUpdates` before starting the sidecar. Keep the token and raw response private. A group or username is insufficient. [Telegram Bot API](https://core.telegram.org/bots/api#getupdates)
2. Place `telegram.local.json` in your private monitor config directory, usually `~/.agent-usage-monitor`. Keep it outside the repo. On Linux and macOS, set file permissions to `0600`. On Windows, keep it under your private user profile and restrict access to your account using file security permissions. The file contains a plaintext bot token.
3. Use this shape, replacing the placeholders locally. The token and numeric IDs below are illustrative.

```json
{
  "token": "BOT_TOKEN_FROM_BOTFATHER",
  "userIds": [123456789],
  "pushAlerts": false
}
```

4. Start the regular local app. Run `npm run telegram -- --check` to validate the file offline. Then run `npm run telegram` in another terminal using the same `PORT`. Use `npm.cmd` on Windows PowerShell.
5. From an allowed private chat, use `/status`, `/usage`, `/quotas`, or `/projects`. Set `pushAlerts` to true and restart the sidecar to also deliver alerts. The bot never replies in groups or to unlisted senders. The authorized private user must initiate the bot conversation before delivery works.

Run one sidecar per bot token. Stop it with Ctrl+C. It discards old queued commands when starting. Alert deduplication is process-local. A restart can send an alert again if its condition still applies. Rotate a leaked token through BotFather.
