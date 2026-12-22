import config from "./playwright.config";
export default { ...config, testMatch: "careless.spec.ts", workers: 5, timeout: 240_000, use: { ...config.use, trace: "off" as const } };
