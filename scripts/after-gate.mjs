// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Vatsal Shah
// Starts the workflows that may run only after ci-gate passed.
import { gh, main } from './lib/check.mjs';

export function followUps({ event, ref, pr, author }) {
  const out = [];
  if (event === 'pull_request' && author === 'dependabot[bot]' && /^\d+$/.test(pr ?? '')) out.push(['dependabot-automerge.yml', { pr }]);
  return out;
}

main(import.meta.url, 'after-gate', () => {
  const e = process.env;
  for (const [workflow, inputs] of followUps({ event: e.GITHUB_EVENT_NAME, ref: e.GITHUB_REF, pr: e.PR_NUMBER, author: e.PR_AUTHOR, sha: e.GITHUB_SHA })) {
    gh(['workflow', 'run', workflow, '--repo', e.GITHUB_REPOSITORY, '--ref', 'main', ...Object.entries(inputs).flatMap(([k, v]) => ['-f', `${k}=${v}`])]);
    console.log(`started ${workflow}`);
  }
  return [];
});
