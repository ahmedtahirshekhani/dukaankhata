export type SocialProfiles = {
  showOnInvoice: boolean;
  facebook: string;
  instagram: string;
  tiktok: string;
  linkedin: string;
  whatsapp1: string;
  whatsapp2: string;
};

export type SocialNetwork = "facebook" | "instagram" | "tiktok" | "linkedin";

export const EMPTY_SOCIAL_PROFILES: SocialProfiles = {
  showOnInvoice: false,
  facebook: "",
  instagram: "",
  tiktok: "",
  linkedin: "",
  whatsapp1: "",
  whatsapp2: "",
};

const SOCIAL_NETWORKS: SocialNetwork[] = [
  "facebook",
  "instagram",
  "tiktok",
  "linkedin",
];

const URL_HINT =
  /^(https?:\/\/)?(www\.)?(facebook|fb|instagram|tiktok|linkedin)\./i;

export function socialProfilesStorageKey(wsId: string) {
  return `companySocialProfiles_${wsId}`;
}

export function normalizeSocialHandle(value: unknown): string {
  if (typeof value !== "string") return "";

  let handle = value.trim();
  if (!handle) return "";

  if (URL_HINT.test(handle) || /^https?:\/\//i.test(handle)) {
    try {
      const withProtocol = /^https?:\/\//i.test(handle)
        ? handle
        : `https://${handle}`;
      const url = new URL(withProtocol);
      const parts = url.pathname
        .split("/")
        .map((part) => decodeURIComponent(part).trim())
        .filter(Boolean)
        .filter(
          (part) =>
            !["company", "in", "pages", "profile.php", "people"].includes(
              part.toLowerCase(),
            ),
        );
      handle = parts[parts.length - 1] || "";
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
