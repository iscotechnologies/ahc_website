/**
 * PM2 process for the /blog/:slug OG-tag service (see deploy/RUNBOOK.md).
 * Started from $DEPLOY_PATH/current with: pm2 startOrReload ecosystem.config.cjs --update-env
 * Supabase vars are read by server.mjs from shared/.env (never committed, never in the release).
 */
const DEPLOY_PATH = process.env.AHC_DEPLOY_PATH || '/var/www/ahc/website';
const PORT = process.env.AHC_OG_PORT || '3300';

module.exports = {
  apps: [
    {
      name: 'ahc-website-og',
      cwd: `${DEPLOY_PATH}/current`,
      script: 'og/server.mjs',
      exec_mode: 'fork',
      instances: 1,
      env: { NODE_ENV: 'production', AHC_OG_PORT: PORT, AHC_ENV_FILE: `${DEPLOY_PATH}/shared/.env` },
      max_memory_restart: '200M',
      kill_timeout: 5000,
      autorestart: true,
      min_uptime: '10s',
      max_restarts: 10,
      time: true,
    },
  ],
};
