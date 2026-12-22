// PM2 app for the TTII LMS TEST site (see deploy/staging/README.md).
// Live is `ttii-api` on 4000 (deploy/ecosystem.config.cjs); this is a separate process on 4100.
module.exports = {
  apps: [
    {
      name: 'ttii-api-staging',
      script: 'apps/api/dist/index.js',
      cwd: '/opt/ttii-lms-staging',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_restarts: 10,
      watch: false,
      max_memory_restart: '600M',
      node_args: ['--env-file=/opt/ttii-lms-staging/.env'],
      env: {
        NODE_ENV: 'production',
      },
      out_file: '/var/log/ttii-lms-staging/api.out.log',
      error_file: '/var/log/ttii-lms-staging/api.err.log',
      merge_logs: true,
      time: true,
    },
  ],
};
