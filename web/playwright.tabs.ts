import config from "./playwright.config";
/** Two tabs of one new account, several times over. */
export default { ...config, testMatch: "mistakes.spec.ts", grep: /two tabs/, repeatEach: 10, workers: 3 };
