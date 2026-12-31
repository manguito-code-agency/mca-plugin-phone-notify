import { maskAddress } from "./text.mjs";

const PUBLIC_ORIGIN = "https://ntfy.sh";

export const isPublicServer = (server) =>
  new URL(server).origin === PUBLIC_ORIGIN;

function ntfySteps({ server, topic }) {
  const steps = [
    "Get the ntfy app from your phone's app store.",
    "In the app, tap + to add a subscription.",
    ...(isPublicServer(server)
      ? []
      : [
          `Turn on "Use another server" and type yours (${maskAddress(server)}).`,
        ]),
    `Type this topic: ${topic}`,
  ];
  return [
    "phone-notify: get the pings on your phone",
    ...steps.map((step, index) => `  ${index + 1}. ${step}`),
    "  Keep the topic private: anyone who knows it can read your pings.",
  ];
}

const STEPS = {
  ntfy: ntfySteps,
  webhook: ({ url }) => [
    `phone-notify: each ping is posted to your webhook (${maskAddress(url)})`,
  ],
  adb: () => [
    "phone-notify: pings go to an Android phone connected to this computer",
    "  Turn on USB debugging on the phone, connect it and allow this computer.",
  ],
};

export const phoneSteps = (settings) => STEPS[settings.transport](settings);
