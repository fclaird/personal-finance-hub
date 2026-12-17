import finance from "../finance-hub/eslint.config.mjs";

export default [
  ...finance,
  {
    rules: {
      // The phone chart keeps the same render-time ref mirror as the desktop stage.
      // Desktop lint does not fail that pattern; keep it a warning here too.
      "react-hooks/refs": "warn",
      "@next/next/no-html-link-for-pages": "off",
    },
  },
];
