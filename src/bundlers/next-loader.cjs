// Gives Next midair's version of a file, if there is one.
const fs = require('node:fs'), path = require('node:path');
module.exports = function (source) {
  const { root } = this.getOptions(), f = path.join(root, '.midair', 'files', path.relative(root, this.resourcePath).replace(/\.[cm]?[jt]sx?$/, '.js'));
  if (path.relative(root, this.resourcePath).startsWith('.midair')) return source;
  this.addDependency?.(f); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : source;
};
