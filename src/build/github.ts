/**
 * Read-only GitHub REST client for release notes and the roadmap.
 * It is used only when a token is given (see bin/build-site.ts). Each failed
 * request prints a warning and that page falls back to the repo's own files.
 */

export interface Release {
  tag: string;
  name: string;
  /** YYYY-MM-DD */
  date: string;
  url: string;
  body: string;
  prerelease: boolean;
}

export interface Milestone {
  title: string;
  url: string;
  /** YYYY-MM-DD */
  due?: string;
  open: number;
  closed: number;
  description: string;
}

export interface Issue {
  number: number;
  title: string;
  url: string;
  labels: string[];
  milestone?: string;
}

export interface Roadmap {
  milestones: Milestone[];
  issues: Issue[];
}

export interface GitHubData {
  releases(repoUrl: string): Promise<Release[] | undefined>;
  roadmap(repoUrl: string): Promise<Roadmap | undefined>;
}

/** "owner/repo" for a github.com URL, else undefined. */
export function githubRepo(url: string): string | undefined {
  const match = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(url.trim());
  return match ? `${match[1]}/${match[2]}` : undefined;
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function day(value: unknown): string | undefined {
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(text(value));
  return match?.[1];
}

export function githubClient(token: string, warn: (message: string) => void): GitHubData {
  async function get(repo: string, path: string): Promise<unknown[] | undefined> {
    const url = `https://api.github.com/repos/${repo}/${path}`;
    try {
      const response = await fetch(url, {
        headers: {
          accept: 'application/vnd.github+json',
          authorization: `Bearer ${token}`,
          'user-agent': 'project-pages',
          'x-github-api-version': '2022-11-28',
        },
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) {
        warn(`GitHub API returned HTTP ${response.status} for ${repo}/${path}`);
        return undefined;
      }
      const data: unknown = await response.json();
      return Array.isArray(data) ? data : undefined;
    } catch (error) {
      warn(`GitHub API request failed for ${repo}/${path}: ${(error as Error).message}`);
      return undefined;
    }
  }

  return {
    async releases(repoUrl) {
      const repo = githubRepo(repoUrl);
      if (!repo) return undefined;
      const data = await get(repo, 'releases?per_page=30');
      if (!data) return undefined;
      return data
        .map(record)
        .filter(item => item.draft !== true)
        .map(item => ({
          tag: text(item.tag_name),
          name: text(item.name) || text(item.tag_name),
          date: day(item.published_at) ?? day(item.created_at) ?? '',
          url: text(item.html_url),
          body: text(item.body).trim(),
          prerelease: item.prerelease === true,
        }))
        .filter(item => item.tag !== '' && item.url.startsWith('https://'));
    },

    async roadmap(repoUrl) {
      const repo = githubRepo(repoUrl);
      if (!repo) return undefined;
      const [milestoneData, issueData] = [
        await get(repo, 'milestones?state=open&per_page=30'),
        await get(repo, 'issues?state=open&per_page=50&sort=updated'),
      ];
      if (!milestoneData || !issueData) return undefined;
      const milestones = milestoneData.map(record).map(item => ({
        title: text(item.title),
        url: text(item.html_url),
        due: day(item.due_on),
        open: Number(item.open_issues ?? 0),
        closed: Number(item.closed_issues ?? 0),
        description: text(item.description).trim(),
      }));
      const issues = issueData
        .map(record)
        .filter(item => item.pull_request === undefined)
        .map(item => ({
          number: Number(item.number ?? 0),
          title: text(item.title),
          url: text(item.html_url),
          labels: (Array.isArray(item.labels) ? item.labels : [])
            .map(label => text(record(label).name))
            .filter(Boolean),
          milestone: text(record(item.milestone).title) || undefined,
        }));
      return {
        milestones: milestones.filter(item => item.title !== '' && item.url.startsWith('https://')),
        issues: issues.filter(item => item.title !== '' && item.url.startsWith('https://')),
      };
    },
  };
}
