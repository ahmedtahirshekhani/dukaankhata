export type SocialProfiles = {
  showOnInvoice: boolean;
  facebook: string;
  instagram: string;
  tiktok: string;
  youtube: string;
  linkedin: string;
  whatsapp1: string;
  whatsapp2: string;
};

export type SocialNetwork =
  | "facebook"
  | "instagram"
  | "tiktok"
  | "youtube"
  | "linkedin";

export const EMPTY_SOCIAL_PROFILES: SocialProfiles = {
  showOnInvoice: false,
  facebook: "",
  instagram: "",
  tiktok: "",
  youtube: "",
  linkedin: "",
  whatsapp1: "",
  whatsapp2: "",
};

const SOCIAL_NETWORKS: SocialNetwork[] = [
  "facebook",
  "instagram",
  "tiktok",
  "youtube",
  "linkedin",
];

const URL_HINT =
  /^(https?:\/\/)?(www\.)?(facebook|fb|instagram|tiktok|youtube|youtu\.be|linkedin)\./i;

const YOUTUBE_URL_HINT =
  /^(https?:\/\/)?(www\.|m\.)?(youtube\.com|youtu\.be)\b/i;

const YOUTUBE_PATH_SKIP = new Set([
  "channel",
  "c",
  "user",
  "featured",
  "videos",
  "shorts",
  "streams",
  "playlists",
  "community",
  "about",
  "watch",
]);

export function socialProfilesStorageKey(wsId: string) {
  return `companySocialProfiles_${wsId}`;
}

function extractHandleFromUrl(value: string, skipParts: string[] = []): string {
  try {
    const withProtocol = /^https?:\/\//i.test(value) ? value : `https://${value}`;
    const url = new URL(withProtocol);
    const skip = new Set(
      ["company", "in", "pages", "profile.php", "people", ...skipParts].map(
        (part) => part.toLowerCase(),
      ),
    );
    const parts = url.pathname
      .split("/")
      .map((part) => decodeURIComponent(part).trim())
      .filter(Boolean)
      .filter((part) => !skip.has(part.toLowerCase()));
    return parts[parts.length - 1] || "";
  } catch {
    return value;
  }
}

export function normalizeSocialHandle(value: unknown): string {
  if (typeof value !== "string") return "";

  let handle = value.trim();
  if (!handle) return "";

  if (URL_HINT.test(handle) || /^https?:\/\//i.test(handle)) {
    handle = extractHandleFromUrl(handle) || handle;
  }

  return handle.replace(/^@+/, "").trim();
}

export function normalizeYoutubeHandle(value: unknown): string {
  if (typeof value !== "string") return "";

  let handle = value.trim();
  if (!handle) return "";

  if (YOUTUBE_URL_HINT.test(handle) || /^https?:\/\//i.test(handle)) {
    try {
      const withProtocol = /^https?:\/\//i.test(handle)
        ? handle
        : `https://${handle}`;
      const url = new URL(withProtocol);
      const host = url.hostname.replace(/^www\./, "").toLowerCase();
      if (host === "youtube.com" || host === "m.youtube.com" || host === "youtu.be") {
        const parts = url.pathname
          .split("/")
          .map((part) => decodeURIComponent(part).trim())
          .filter(Boolean);
        const meaningful = parts.filter(
          (part) => !YOUTUBE_PATH_SKIP.has(part.toLowerCase()),
        );
        handle = meaningful[0] || parts[parts.length - 1] || "";
      }
    } catch {
      // Keep the original text if it is not a valid URL.
    }
  }

  return handle.replace(/^@+/, "").trim();
}

export function normalizeWhatsAppDisplay(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.trim();
}

export function parseSocialProfiles(value: unknown): SocialProfiles {
  let source = value;

  if (typeof value === "string") {
    try {
      source = JSON.parse(value);
    } catch {
      return { ...EMPTY_SOCIAL_PROFILES };
    }
  }

  if (!source || typeof source !== "object") {
    return { ...EMPTY_SOCIAL_PROFILES };
  }

  const raw = source as Record<string, unknown>;
  const profiles: SocialProfiles = {
    showOnInvoice: Boolean(raw.showOnInvoice),
    facebook: normalizeSocialHandle(raw.facebook),
    instagram: normalizeSocialHandle(raw.instagram),
    tiktok: normalizeSocialHandle(raw.tiktok),
    youtube: normalizeYoutubeHandle(raw.youtube),
    linkedin: normalizeSocialHandle(raw.linkedin),
    whatsapp1: normalizeWhatsAppDisplay(raw.whatsapp1),
    whatsapp2: normalizeWhatsAppDisplay(raw.whatsapp2),
  };

  if (!hasFilledSocialProfiles(profiles)) {
    profiles.showOnInvoice = false;
  }

  return profiles;
}

export function hasFilledSocialProfiles(profiles: SocialProfiles): boolean {
  return Boolean(
    profiles.facebook ||
      profiles.instagram ||
      profiles.tiktok ||
      profiles.youtube ||
      profiles.linkedin ||
      profiles.whatsapp1 ||
      profiles.whatsapp2,
  );
}

export function getVisibleSocialProfiles(
  profiles?: SocialProfiles | null,
): SocialProfiles | null {
  if (!profiles?.showOnInvoice || !hasFilledSocialProfiles(profiles)) {
    return null;
  }
  return profiles;
}

export function getSocialProfileUrl(
  network: SocialNetwork,
  handle: string,
): string {
  const encoded = encodeURIComponent(handle);
  switch (network) {
    case "facebook":
      return `https://www.facebook.com/${encoded}`;
    case "instagram":
      return `https://www.instagram.com/${encoded}`;
    case "tiktok":
      return `https://www.tiktok.com/@${encoded}`;
    case "youtube":
      if (/^UC[\w-]{22}$/i.test(handle)) {
        return `https://www.youtube.com/channel/${encoded}`;
      }
      return `https://www.youtube.com/@${encoded}`;
    case "linkedin":
      return `https://www.linkedin.com/company/${encoded}`;
  }
}

export function getFilledSocialNetworks(profiles: SocialProfiles) {
  return SOCIAL_NETWORKS.filter((network) => Boolean(profiles[network])).map(
    (network) => ({
      network,
      handle: profiles[network],
      href: getSocialProfileUrl(network, profiles[network]),
    }),
  );
}
