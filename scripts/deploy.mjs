// 构建并发布到 GitHub Pages（gh-pages 分支）：npm run deploy
import { execSync } from 'node:child_process'; import { cpSync, rmSync, writeFileSync } from 'node:fs';
const out = (c) => execSync(c, { encoding: 'utf8' }).trim(), run = (c, cwd) => execSync(c, { cwd, stdio: 'inherit' });
const url = out('git remote get-url origin'), name = out('git config user.name'), mail = out('git config user.email');
run('npx vite build'); rmSync('.deploy', { recursive: true, force: true }); cpSync('dist', '.deploy', { recursive: true }); writeFileSync('.deploy/.nojekyll', '');
run('git init -q -b gh-pages', '.deploy'); run(`git config user.name "${name}"`, '.deploy'); run(`git config user.email "${mail}"`, '.deploy'); run('git config core.autocrlf false', '.deploy');
run('git add -A', '.deploy'); run('git commit -q -m "Deploy site"', '.deploy'); run(`git push -q -f ${url} gh-pages`, '.deploy'); rmSync('.deploy', { recursive: true, force: true });
