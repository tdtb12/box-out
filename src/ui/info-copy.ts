/** Every visible string on the Info page, in one place so a translation adds one object and
 * touches no markup. Words follow GLOSSARY.md: mark (not pick), Run (not scan), deleted folder. */

export const infoCopy = {
  en: {
    navInfo: "Info",
    statusTag: "Guide · 4 steps",
    statusLine: "Library → Run → Review → Apply",
    statusNote: "Files are moved, never deleted",

    heroEyebrow: "Photo & video cleanup, in your browser",
    heroTitle: "How box-out works",
    heroDesc:
      "box-out looks at every photo and video in a folder and suggests keep or delete, each with a reason of at most 20 words. Look-alikes from the same day are grouped with one suggested keeper. You make the final call, and the files you mark for deletion are moved to a deleted folder, never erased.",
    start: "Start",
    backTo: (tab: string) => `Back to ${tab}`,
    heroBadge: "Local run: nothing leaves your computer",

    stepsHeading: "Four steps",
    steps: [
      {
        title: "Library",
        desc: "Open a folder of photos and videos, such as an unzipped Google Takeout export. box-out reads it from your disk; nothing is installed or uploaded.",
        tag: "Any folder, Takeout included",
      },
      {
        title: "Run",
        desc: "A local run is free and finds blurry, dark, screenshot and accidental shots, plus same-day look-alikes. A full run adds an AI review with your own Gemini or Claude key; you see the estimated cost first.",
        tag: "Local free · Full with your key",
      },
      {
        title: "Review",
        desc: "Choose the keeper in each look-alike group, then go through everything by day. Mark keep or delete with a click or the k, d and u keys; your mark always beats the suggestion.",
        tag: "You decide, keyboard-first",
      },
      {
        title: "Apply",
        desc: "Apply moves every file marked delete, with its Takeout sidecar or Live Photo clip, into the deleted folder and writes manifests for Google Photos and rclone. History can restore any batch.",
        tag: "Reversible: restore any batch",
      },
    ],

    flagsHeading: "What a local run catches",
    flagsSub: "These are suggested for deletion, with the reason shown on each card. Thresholds are adjustable in Run.",
    flags: [
      { badge: "Blurry", desc: "Very little fine detail: out of focus or shaken." },
      { badge: "Dark", desc: "Almost completely dark: a pocket or covered-lens shot." },
      { badge: "Screenshot", desc: "A screenshot name, or a screen-shaped image without camera data." },
      { badge: "Short clip", desc: "A video only a moment long, probably recorded by accident." },
      { badge: "Look-alikes", desc: "Same-day near-copies: the sharpest is suggested as the keeper." },
    ],

    privacyHeading: "Your photos stay yours",
    privacySub: "box-out is a static page with no server. The browser tab does all the work.",
    privacy: [
      { title: "No upload on a local run", desc: "Photos are read and analysed inside this tab. A local run makes no network requests at all." },
      { title: "A full run talks to one provider", desc: "Each image goes as a 512 px JPEG, made on the fly and never stored, only to the AI provider you pick. The page's security policy blocks every other address." },
      { title: "Your key stays here", desc: "Your API key stays in this tab's memory unless you tick Remember on this device, and is only sent to its own provider." },
      { title: "Moved, never deleted", desc: "Apply moves files into the deleted folder and never overwrites. Restore puts a batch back exactly as it was." },
    ],

    whyHeading: "Why I built this",
    // TODO(user): replace with the real story before shipping.
    whyBody: "[placeholder] Write here why box-out exists.",
  },
};

/** Plain strings, not literals, so a translation can be typed as `InfoCopy`. */
export type InfoCopy = (typeof infoCopy)["en"];
