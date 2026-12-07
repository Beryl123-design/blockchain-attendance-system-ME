import firebaseRulesPlugin from "@firebase/eslint-plugin-security-rules";

export default [
  {
    ignores: ["dist/**/*", ".next/**/*", "node_modules/**/*", "blockchain-attendance-backend/**/*"],
  },
  firebaseRulesPlugin.configs["flat/recommended"],
];
