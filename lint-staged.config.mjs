export default {
  "*.{ts,mjs}": ["oxlint --fix", "oxfmt", () => "tsc"],
};
