// The OpenAPI theme ships CommonJS. "unambiguous" keeps Babel from treating those files as ES
// modules (it would add `import` helpers to them, and webpack would then lose their exports).
module.exports = {
  presets: [require.resolve('@docusaurus/core/lib/babel/preset')],
  sourceType: 'unambiguous',
};
