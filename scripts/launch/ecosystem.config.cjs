const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const logs = path.join(root, '.project-local', 'task-runtime', 'logs', 'pm2');

module.exports = {
  apps: [
    {
      name: 'ArcheAxis-Knowledge-OS-api',
      script: 'python',
      args: '-m app.runtime_entrypoint core',
      cwd: root,
      out_file: path.join(logs, 'api-out.log'),
      error_file: path.join(logs, 'api-error.log'),
      interpreter: 'none',
      autorestart: true,
      max_restarts: 10,
      min_uptime: '10s',
      env: {
        PYTHONUNBUFFERED: '1'
      }
    },
    {
      name: 'hermes-sleep-loop-worker',
      script: 'python',
      args: 'scripts/sleep_loop_worker.py',
      cwd: root,
      interpreter: 'none',
      autorestart: true,
      max_restarts: 20,
      min_uptime: '10s',
      out_file: path.join(logs, 'pm2-worker-out.log'),
      error_file: path.join(logs, 'pm2-worker-error.log'),
      merge_logs: true,
      env: {
        PYTHONUNBUFFERED: '1',
        SLEEP_LOOP_IDLE_SECONDS: '30'
      }
    }
  ]
};
