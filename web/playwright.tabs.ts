import config from "./playwright.config";
/** Two tabs of one new account, several times over. */
export default { ...config, testMatch: "mistakes.spec.ts", grep: /two tabs|page is closed/, repeatEach: 5, workers: 3 };
