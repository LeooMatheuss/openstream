/* global module */
/**
 * Remove @font-face que baixam fontes de outros sites (a Roboto do CSS do Shaka vem do Google Fonts).
 * Ninguém de fora recebe o IP de quem assiste, e a CSP não precisa liberar origens de fontes (ADR 0028).
 */
module.exports = () => ({
  postcssPlugin: 'sem-fontes-externas',
  AtRule: {
    'font-face'(rule) {
      let external = false;
      rule.walkDecls('src', (decl) => {
        if (/url\(\s*['"]?https?:/i.test(decl.value)) external = true;
      });
      if (external) rule.remove();
    },
  },
});
module.exports.postcss = true;
