// Concise needs Node 24+: the server imports node:sqlite (stable only from
// Node 24 — older builds either lack it entirely or require a flag), and the
// web toolchain (Vite/Rolldown) needs at least Node 22.12. Without this check,
// running one of the affected scripts (see package.json's "pre*" hooks) on an
// older Node fails several layers down with a cryptic error — "No such
// built-in module: node:sqlite" or a native-binding load failure — instead of
// telling you what's actually wrong. Deliberately dependency-free (plain JS,
// no imports) so it runs correctly on ANY Node version, including ones too
// old to load the rest of the project.
const REQUIRED_MAJOR = 24;
const major = Number(process.versions.node.split('.')[0]);

if (major < REQUIRED_MAJOR) {
  console.error(
    `\nConcise requires Node.js ${REQUIRED_MAJOR}+ — found ${process.version}.\n` +
    'Switch to a supported version first:\n' +
    '  nvm install 24 && nvm use 24     (nvm)\n' +
    '  fnm install 24 && fnm use 24     (fnm)\n',
  );
  process.exit(1);
}
