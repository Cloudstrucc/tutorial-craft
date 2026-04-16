/**
 * githubPusher.js — commits generated tutorial assets and pushes them to GitHub.
 *
 * Expects in .env:
 *   GITHUB_REPO           = owner/repo  (e.g. "acme/docs")
 *   GITHUB_TOKEN          = ghp_...     (Personal Access Token with repo scope)
 *   GITHUB_BRANCH         = main        (branch to push to)
 *   GITHUB_TUTORIALS_PATH = tutorials   (subfolder inside the repo)
 */

const simpleGit = require('simple-git');
const path = require('path');

const PROJECT_ROOT = path.resolve(__dirname, '..');

/**
 * Push a completed tutorial to GitHub.
 *
 * @param {object} job        Completed job object
 * @param {object} result     Result from markdownWriter { title, mdPath, ... }
 * @returns {Promise<string>} Public GitHub URL to the tutorial markdown file
 */
async function pushToGitHub(job, result) {
  const repo    = process.env.GITHUB_REPO;
  const token   = process.env.GITHUB_TOKEN;
  const branch  = process.env.GITHUB_BRANCH  || 'main';
  const tutPath = process.env.GITHUB_TUTORIALS_PATH || 'tutorials';

  if (!repo)  throw new Error('GITHUB_REPO is not set in .env');
  if (!token) throw new Error('GITHUB_TOKEN is not set in .env');

  const git = simpleGit(PROJECT_ROOT);

  // Make sure git is initialised in the project root
  const isRepo = await git.checkIsRepo().catch(() => false);
  if (!isRepo) {
    await git.init();
    await git.remote(['add', 'origin', `https://github.com/${repo}.git`]);
  }

  // Relative path from project root to this tutorial folder
  const relTutorialDir = path.relative(PROJECT_ROOT, job.outputDir);

  // Stage the tutorial folder
  await git.add([relTutorialDir]);

  // Check whether there is anything to commit
  const status = await git.status();
  if (status.staged.length === 0) {
    // Nothing new to commit — tutorial already pushed
    return buildGitHubUrl(repo, branch, tutPath, job.id);
  }

  await git.commit(`docs: add tutorial "${result.title}" [tutorialcraft]`);

  // Push using token-authenticated URL (does not modify stored remote config)
  const authUrl = `https://${token}@github.com/${repo}.git`;
  await git.push(authUrl, `HEAD:${branch}`);

  return buildGitHubUrl(repo, branch, tutPath, job.id);
}

function buildGitHubUrl(repo, branch, tutPath, jobId) {
  return `https://github.com/${repo}/blob/${branch}/${tutPath}/${jobId.slice(0, 8)}/tutorial.md`;
}

module.exports = { pushToGitHub };
