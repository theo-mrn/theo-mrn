// Pulls your real numbers from the GitHub GraphQL API into data/stats.json.
// Token: STATS_TOKEN or GITHUB_TOKEN from the environment, else `gh auth token`.
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const config = JSON.parse(readFileSync(new URL('../config.json', import.meta.url)));
const token =
  process.env.STATS_TOKEN ||
  process.env.GITHUB_TOKEN ||
  execSync('gh auth token', { encoding: 'utf8' }).trim();

async function gql(query, variables = {}) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'profile-readme' },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (json.errors) throw new Error(JSON.stringify(json.errors, null, 2));
  return json.data;
}

const LEVEL = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };

const { user } = await gql(
  `query($login: String!) {
    user(login: $login) {
      createdAt
      pullRequests { totalCount }
      issues { totalCount }
      repositories(ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC, first: 100) {
        totalCount
        nodes {
          name description stargazerCount
          primaryLanguage { name color }
          languages(first: 20) { edges { size node { name color } } }
        }
      }
      contributionsCollection {
        contributionCalendar {
          totalContributions
          weeks { contributionDays { date contributionCount contributionLevel } }
        }
      }
    }
  }`,
  { login: config.login },
);

// All-time commits: one contributionsCollection per year since the account was created.
const firstYear = new Date(user.createdAt).getUTCFullYear();
const thisYear = new Date().getUTCFullYear();
const yearFields = [];
for (let y = firstYear; y <= thisYear; y++) {
  yearFields.push(
    `y${y}: contributionsCollection(from: "${y}-01-01T00:00:00Z", to: "${y}-12-31T23:59:59Z") { totalCommitContributions restrictedContributionsCount }`,
  );
}
const years = (await gql(`query($login: String!) { user(login: $login) { ${yearFields.join('\n')} } }`, { login: config.login })).user;
const commits = Object.values(years).reduce((n, y) => n + y.totalCommitContributions + y.restrictedContributionsCount, 0);

// Languages: every public, non-fork repo weighs the same (one huge repo can't drown the rest).
// The profile repo itself is left out. Languages in config.hiddenLanguages are removed at the
// end and the rest is scaled back to 100%, so a hidden language's repo doesn't inflate others.
const hidden = new Set((config.hiddenLanguages || []).map((l) => l.toLowerCase()));
const counted = user.repositories.nodes.filter(
  (r) => r.name.toLowerCase() !== config.login.toLowerCase() && r.languages.edges.length > 0,
);
const weight = {};
const colors = {};
for (const repo of counted) {
  const total = repo.languages.edges.reduce((n, e) => n + e.size, 0);
  for (const { size, node } of repo.languages.edges) {
    weight[node.name] = (weight[node.name] || 0) + size / total / counted.length;
    colors[node.name] = node.color;
  }
}
const kept = Object.entries(weight).filter(([name]) => !hidden.has(name.toLowerCase()));
const keptTotal = kept.reduce((n, [, w]) => n + w, 0) || 1;
const languages = kept
  .sort((a, b) => b[1] - a[1])
  .map(([name, w]) => ({ name, color: colors[name], share: w / keptTotal }));

// Contribution calendar and streaks over the last year.
const days = user.contributionsCollection.contributionCalendar.weeks.flatMap((w) =>
  w.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount, level: LEVEL[d.contributionLevel] ?? 0 })),
);
let longest = { length: 0, start: null, end: null };
let run = 0;
days.forEach((d, i) => {
  run = d.count > 0 ? run + 1 : 0;
  if (run > longest.length) longest = { length: run, start: days[i - run + 1].date, end: d.date };
});
let current = 0;
for (let i = days.length - 1; i >= 0; i--) {
  if (days[i].count > 0) current++;
  else if (i === days.length - 1) continue; // today can still be empty
  else break;
}

const stats = {
  generatedAt: new Date().toISOString(),
  commits,
  pullRequests: user.pullRequests.totalCount,
  issues: user.issues.totalCount,
  stars: user.repositories.nodes.reduce((n, r) => n + r.stargazerCount, 0),
  repos: user.repositories.totalCount,
  languages,
  calendar: { total: user.contributionsCollection.contributionCalendar.totalContributions, days },
  streak: { longest, current },
  repoInfo: Object.fromEntries(
    user.repositories.nodes.map((r) => [
      r.name.toLowerCase(),
      { stars: r.stargazerCount, language: r.primaryLanguage?.name ?? null, color: r.primaryLanguage?.color ?? null },
    ]),
  ),
};

mkdirSync(new URL('../data/', import.meta.url), { recursive: true });
writeFileSync(new URL('../data/stats.json', import.meta.url), JSON.stringify(stats, null, 2) + '\n');
console.log(
  `commits ${stats.commits} · PRs ${stats.pullRequests} · issues ${stats.issues} · stars ${stats.stars} · repos ${stats.repos} · longest streak ${longest.length}d · current ${current}d`,
);
