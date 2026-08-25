export const PLATFORMS: Record<string, string[]> = {
  sitecore: ["xm-cloud", "xp-10.x"],
  optimizely: ["cms-12", "cms-11"],
  umbraco: ["13-lts", "12", "11", "10-lts"],
  contentful: ["current"],
  contentstack: ["current"],
};

export const FAMILIES = [
  ["MIG", "MIG — migration"],
  ["UPG", "UPG — upgrade"],
  ["ASMT", "ASMT — assessment"],
  ["ENV", "ENV — environment"],
  ["CNT", "CNT — content"],
  ["INT", "INT — integration"],
  ["OPS", "OPS — operations"],
  ["CORE", "CORE — platform core"],
  ["PERS", "PERS — personalization"],
] as const;

export const EXAMPLE_QUERIES = [
  "content migration CLI",
  "NuGet package upgrade",
  "rate limits deployment",
  "cache invalidation",
];

export const EXAMPLE_QUESTIONS = [
  "How do I migrate content into Sitecore XM Cloud?",
  "What breaks when upgrading Umbraco 8 to 13?",
  "How does the Optimizely CMS 11 to 12 upgrade work?",
  "What rate limits apply when deploying to XM Cloud?",
];
