// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Vatsal Shah
// Fills generated blocks in the Markdown sources before the HTML site is built.
import { DOCS, fill, list, read, readJson, write } from './lib/check.mjs';

/** The pinned `uses:` value for an action, taken from this repository's workflows. */
export function pin(action) {
  const [owner, repo] = action.split('/');
  for (const f of list('.github/workflows')) {
    const m = new RegExp(`uses: ${owner}/${repo}(?:/[\\w-]+)?@([0-9a-f]{40}) # (\\S+)`).exec(read(f));
    if (m) return `${action}@${m[1]} # ${m[2]}`;
  }
  throw new Error(`no pinned ${action} in .github/workflows`);
}

export function actionExample(version) {
  return [
    '```yaml',
    'name: UI audit',
    'on: [pull_request]',
    'permissions:',
    '  contents: read',
    'jobs:',
    '  rachnasutra:',
    '    runs-on: ubuntu-latest',
    '    timeout-minutes: 10',
    '    permissions:',
    '      contents: read',
    '      security-events: write',
    '    steps:',
    `      - uses: ${pin('actions/checkout')}`,
    '        with:',
    '          persist-credentials: false',
    '      - name: RachnaSutra',
    '        id: rachnasutra',
    `        uses: shahvatsalofficial/rachnasutra/action@v${version}`,
    '        with:',
    '          fail-on: confirmed-critical',
    '          path: .',
    `          version: ${version}`,
    '      - name: Upload findings',
    '        if: always() && steps.rachnasutra.outputs.sarif-path && github.event.pull_request.head.repo.fork != true',
    `        uses: ${pin('github/codeql-action/upload-sarif')}`,
    '        with:',
    '          sarif_file: ${{ steps.rachnasutra.outputs.sarif-path }}',
    '          category: rachnasutra',
    '```',
  ].join('\n');
}

export function generate() {
  const { version } = readJson('package.json');
  const put = (file, name, body) => write(file, fill(read(file), name, body));
  for (const f of ['action/README.md', 'README.md', `${DOCS}/11-deployment-and-ci.md`]) put(f, 'action-example', actionExample(version));
  write('action/action.yml', read('action/action.yml').replace(/uses: actions\/setup-node@.*$/m, `uses: ${pin('actions/setup-node')}`).replace(/(^  version:\n(?: {4}.*\n)*? {4}default: )\S+$/m, `$1${version}`));
}
