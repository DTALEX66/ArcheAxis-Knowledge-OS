"""Real normal/linked/concurrent/failing run and adversarial path regression."""

import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path, PureWindowsPath
from unittest.mock import Mock, patch

LAUNCHER = Path(__file__).resolve().parents[2] / 'scripts/runtime/dev.py'
SPEC = importlib.util.spec_from_file_location('dev_paths', LAUNCHER)
dev = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(dev)


def test_cross_drive_pytest_does_not_need_an_invalid_tauri_overlay(tmp_path):
    import pytest

    # The common Git directory owns the artifacts, while the checkout can be on C:.
    run = tmp_path / 'run'
    paths = {name: run / name for name in ('tmp', 'logs', 'artifacts', 'cache', 'build')}
    paths.update(run=run, root=PureWindowsPath('C:/worktree'),
                 frontend_dist=PureWindowsPath('D:/runs/test/frontend-dist'),
                 tauri_config=run / 'tmp/tauri-build.json')
    values = {'ARCHEAXIS_SOURCE_COMMIT': 'a'*40, 'ARCHEAXIS_SOURCE_PATCH_SHA256': 'b'*64,
              'ARCHEAXIS_TAURI_CONFIG': str(paths['tauri_config'])}
    with patch.object(dev, 'environment', return_value=values), \
            patch.object(dev, 'tauri_overlay', side_effect=ValueError('different volumes')) as overlay:
        # A real build still requires the original relative-path contract.
        with pytest.raises(ValueError, match='different volumes'):
            dev.prepare(paths)
        assert not run.exists()
        env = dev.prepare(paths, pytest_only=True)
        overlay.assert_called_once()
    assert 'ARCHEAXIS_TAURI_CONFIG' not in env
    assert not paths['tauri_config'].exists()
    assert (run / 'run-metadata.json').is_file()


class DevelopmentPaths(unittest.TestCase):
    def test_launcher_streams_preserve_unicode_with_inherited_gbk(self):
        script = ("import importlib.util; "
                  f"s=importlib.util.spec_from_file_location('dev_stream_test',{str(LAUNCHER)!r}); "
                  "m=importlib.util.module_from_spec(s); s.loader.exec_module(m); "
                  "m.configure_console_streams(); print('\\u2713 星环'); "
                  "print('\\u2713 诊断',file=m.sys.stderr)")
        child_env = {**os.environ, "PYTHONUTF8": "0", "PYTHONIOENCODING": "gbk"}
        result = subprocess.run([sys.executable, "-B", "-c", script], env=child_env, capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr.decode("utf-8", errors="replace"))
        self.assertEqual(result.stdout.decode("utf-8").strip(), "✓ 星环")
        self.assertEqual(result.stderr.decode("utf-8").strip(), "✓ 诊断")

    def test_identity_rejects_link_before_reading_target(self):
        target = self.repo.parent / 'private-target.txt'
        target.write_text('fixture-only', encoding='utf-8')
        linked = self.repo / 'source.txt'
        try:
            linked.symlink_to(target)
        except OSError as error:
            # A junction can only redirect a directory, so it cannot stand in for
            # a file symlink here. The counterpart for directory reparse points is
            # test_reparse_run_is_refused_before_overlay_read, which can fall back
            # to a junction on non-admin Windows hosts.
            self.skipTest(f'file symlink unavailable ({error}); junction cannot replace a file link')
        with (patch.object(Path, 'open', side_effect=AssertionError('must not read target')),
              self.assertRaisesRegex(ValueError, 'linked')):
            dev.worktree_identity(self.repo)

    def test_identity_rejects_private_untracked_source(self):
        private = self.repo / '.env.local'
        private.write_text('fixture-only', encoding='utf-8')
        with (patch.object(Path, 'open', side_effect=AssertionError('must not read private file')),
              self.assertRaisesRegex(ValueError, 'protected source')):
            dev.worktree_identity(self.repo)

    def test_pytest_basetemp_stays_out_of_run_evidence(self):
        dev_root = self.repo / '.project-local'
        paths = {'dev': dev_root, 'run': dev_root / 'runs' / 'abcdef0123' / 'run1'}
        basetemp = dev.pytest_basetemp(paths)
        assert basetemp.parent == dev_root / 'task-runtime' / 'pytest-tmp'
        assert basetemp.name == 'basetemp-abcdef0123-run1'
        assert basetemp.relative_to(dev_root).parts[:2] == ('task-runtime', 'pytest-tmp')

    def test_pytest_scratch_two_worktrees_same_run_id_preserve_legacy_and_receipts(self):
        # Stand-in child only writes to the provided basetemp; exercises the real
        # launcher, Git worktree identity, metadata, ledger and execution receipt
        # without running a separate repository-wide pytest suite.
        (self.repo / 'pytest.py').write_text(
            "import pathlib,sys\n"
            "p=pathlib.Path(next(x.split('=',1)[1] for x in sys.argv if x.startswith('--basetemp=')))\n"
            "p.mkdir(exist_ok=False)\n"
            "(p/'proof.txt').write_text(pathlib.Path.cwd().name,encoding='utf-8')\n",
            encoding='utf-8')
        self.run_git('add', 'pytest.py')
        self.run_git('commit', '-qm', 'synthetic pytest child')
        linked = self.repo.parent / 'linked fixture'
        self.run_git('worktree', 'add', '--detach', str(linked))
        roots = (self.repo, linked)
        run_id = 'same-id_1'
        paths = [dev.layout(r, run_id) for r in roots]
        expected = [dev.pytest_basetemp(p) for p in paths]
        self.assertNotEqual(expected[0], expected[1])
        legacy = expected[0].parent / f'basetemp-{run_id}'
        legacy.mkdir(parents=True)
        (legacy / 'unique.txt').write_bytes(b'keep old evidence')
        for root, path, scratch in zip(roots, paths, expected):
            command = [sys.executable, '-B', str(LAUNCHER), '--root', str(root),
                       '--run-id', run_id, '--pytest']
            completed = subprocess.run(command, env=self.env, capture_output=True)
            self.assertEqual(completed.returncode, 0, completed.stderr)
            self.assertEqual((scratch / 'proof.txt').read_text(encoding='utf-8'), root.name)
            descriptor = {'planned_path': scratch.relative_to(path['dev']).as_posix(),
                          'retention': 'REVIEW_ONLY', 'automatic_deletion': False}
            for receipt_path in (path['run'] / 'run-metadata.json',
                                 path['artifacts'] / 'execution.json'):
                self.assertEqual(json.loads(receipt_path.read_text(encoding='utf-8'))['pytest_scratch'],
                                 descriptor)
            ledger = json.loads(dev.ledger_path(path).read_text(encoding='utf-8'))
            self.assertEqual(ledger['runs'][dev.run_key(path)]['pytest_scratch'], descriptor)
            repeated = subprocess.run(command, env=self.env, capture_output=True)
            self.assertNotEqual(repeated.returncode, 0)
            self.assertEqual((scratch / 'proof.txt').read_text(encoding='utf-8'), root.name)
        self.assertEqual((legacy / 'unique.txt').read_bytes(), b'keep old evidence')
        self.assertEqual((expected[0] / 'proof.txt').read_text(encoding='utf-8'), roots[0].name)
        self.assertEqual((expected[1] / 'proof.txt').read_text(encoding='utf-8'), roots[1].name)
        reporter = LAUNCHER.with_name('project_storage.py')
        report_env = dict(self.env, PYTHONIOENCODING='utf-8')
        status = subprocess.run([sys.executable, '-B', str(reporter), 'status', '--repo',
                                 str(self.repo), '--json'], env=report_env, capture_output=True)
        self.assertEqual(status.returncode, 0, status.stderr)
        rows = {row['key']: row for row in json.loads(status.stdout)['runs']}
        for path, scratch in zip(paths, expected):
            self.assertEqual(rows[dev.run_key(path)]['pytest_scratch']['planned_path'],
                             scratch.relative_to(path['dev']).as_posix())
        plan = subprocess.run([sys.executable, '-B', str(reporter), 'plan', '--repo',
                               str(self.repo), '--grace-seconds', '0', '--json'],
                              env=report_env, capture_output=True)
        self.assertEqual(plan.returncode, 0, plan.stderr)
        review = json.loads(plan.stdout)
        self.assertFalse(review['deletion_authorized'])
        for candidate in review['candidates']:
            self.assertTrue(set(candidate['paths']).issubset({'tmp', 'logs'}))
        self.assertEqual((legacy / 'unique.txt').read_bytes(), b'keep old evidence')

    def test_pytest_preexisting_and_redirected_scratch_refused(self):
        paths = dev.layout(self.repo, 'existing')
        scratch = dev.pytest_basetemp(paths)
        scratch.mkdir(parents=True)
        (scratch / 'proof.txt').write_bytes(b'retain')
        with self.assertRaisesRegex(ValueError, 'already exists'):
            dev.new_pytest_basetemp(paths)
        result = subprocess.run([sys.executable, '-B', str(LAUNCHER), '--root', str(self.repo),
                                 '--run-id', 'existing', '--pytest'], env=self.env, capture_output=True)
        self.assertEqual(result.returncode, 2, result.stderr)
        self.assertFalse(paths['run'].exists())
        self.assertEqual((scratch / 'proof.txt').read_bytes(), b'retain')
        invalid = dict(paths, run=paths['dev'] / 'runs' / 'not-identity' / 'invalid')
        with self.assertRaisesRegex(ValueError, 'invalid pytest run identity'):
            dev.pytest_basetemp(invalid)
        redirected = dev.layout(self.repo, 'redirected')
        link = dev.pytest_basetemp(redirected)
        outside = self.repo.parent / 'outside'
        outside.mkdir()
        (outside / 'proof.txt').write_bytes(b'untouched')
        try:
            link.symlink_to(outside, target_is_directory=True)
        except OSError as exc:
            self.skipTest(f'directory symlink unavailable: {exc}')
        with self.assertRaisesRegex(ValueError, 'linked development path'):
            dev.new_pytest_basetemp(redirected)
        self.assertEqual((outside / 'proof.txt').read_bytes(), b'untouched')

    def test_identity_allows_the_public_example_template_but_not_a_value_env_file(self):
        example = self.repo / '.env.example'
        example.write_text('OPENAI_API_KEY=\n', encoding='utf-8')
        self.run_git('add', '.env.example')
        self.run_git('commit', '-qm', 'example template')
        dirty, digest = dev.worktree_identity(self.repo)
        self.assertFalse(dirty)
        self.assertEqual(len(digest), 64)
        private = self.repo / '.env.production'
        private.write_text('fixture-only', encoding='utf-8')
        with (patch.object(Path, 'open', side_effect=AssertionError('must not read private file')),
              self.assertRaisesRegex(ValueError, 'protected source')):
            dev.worktree_identity(self.repo)

    @unittest.skipUnless(os.name == 'nt', 'Windows junction regression')
    def test_identity_rejects_junction_ancestor(self):
        target = self.repo.parent / 'outside-sources'
        target.mkdir()
        (target / 'source.txt').write_text('fixture-only', encoding='utf-8')
        link = self.repo / 'linked'
        result = subprocess.run(['cmd', '/c', 'mklink', '/J', str(link), str(target)],
                                capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        try:
            with (patch.object(dev, 'git', side_effect=['', 'linked/source.txt']),
                  self.assertRaisesRegex(ValueError, 'linked')):
                dev.worktree_identity(self.repo)
        finally:
            link.rmdir()

    def test_protected_drives_are_rejected_before_filesystem_access(self):
        for drive in ('E:', 'F:'):
            with self.assertRaisesRegex(ValueError, 'protected drive'):
                dev.safe_path(Path(f'{drive}/not-authorized'))

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='runtime-paths-')
        self.addCleanup(self.temp.cleanup)
        self.repo = Path(self.temp.name) / '项目 with spaces'
        self.repo.mkdir()
        self.run_git('init', '-q')
        self.run_git('config', 'user.email', 'fixture@example.invalid')
        self.run_git('config', 'user.name', 'Path fixture')
        (self.repo / '.gitignore').write_text('.project-local/\n', encoding='utf-8')
        self.run_git('add', '.gitignore')
        self.run_git('commit', '-qm', 'fixture')
        self.env = dict(os.environ)
        self.env.pop('ARCHEAXIS_DEV_ROOT', None)
        self.env.pop('ARCHEAXIS_RUN_ROOT', None)
        self.env_patch = patch.dict(os.environ, self.env, clear=True)
        self.env_patch.start()
        self.addCleanup(self.env_patch.stop)

    def run_git(self, *args):
        return subprocess.check_output(['git', '-C', str(self.repo), *args],
                                       text=True, encoding='utf-8', stderr=subprocess.STDOUT)

    def command(self, root=None, exit_code=0):
        return [sys.executable, '-B', str(LAUNCHER), '--root', str(root or self.repo), '--',
                sys.executable, '-B', '-c',
                'import os,pathlib,sys; '
                'pathlib.Path(os.environ["TMP"],"proof.txt").write_text("ok"); '
                f'sys.exit({exit_code})']

    def test_normal_run_writes_only_ignored_root_and_records_failure(self):
        before = {p.relative_to(self.repo) for p in self.repo.rglob('*') if '.git' not in p.parts}
        result = subprocess.run(self.command(exit_code=7), env=self.env, capture_output=True)
        self.assertEqual(result.returncode, 7, result.stderr)
        receipts = list(self.repo.glob('.project-local/runs/*/*/artifacts/execution.json'))
        self.assertEqual(len(receipts), 1)
        receipt = json.loads(receipts[0].read_text(encoding='utf-8'))
        self.assertEqual(receipt['exit_code'], 7)
        self.assertEqual(len(receipt['source_commit']), 40)
        metadata = json.loads((receipts[0].parent.parent / 'run-metadata.json').read_text(encoding='utf-8'))
        self.assertEqual(metadata['source_commit'], receipt['source_commit'])
        self.assertEqual(metadata['status'], 'failed')
        self.assertEqual(metadata['retention'], 'DIAGNOSTIC_PRESERVE')
        self.assertFalse(metadata['automatic_deletion'])
        self.assertEqual(metadata['task']['name'], 'dev command')
        self.assertTrue(metadata['task']['regenerable'])
        self.assertEqual(metadata['lease']['state'], 'released')
        self.assertEqual(metadata['lease']['holder_pid'], metadata['pid'])
        self.assertEqual(metadata['heartbeat']['pid'], metadata['pid'])
        self.assertEqual(receipt['run_state'], 'failed')
        self.assertEqual(receipt['output_summary']['bytes'], 0)
        ledger = json.loads((self.repo / '.project-local/task-runtime/run-ledger.json').read_text(encoding='utf-8'))
        entry = next(iter(ledger['runs'].values()))
        self.assertEqual(entry['status'], 'failed')
        self.assertEqual(entry['lease_state'], 'released')
        self.assertEqual(entry['exit_code'], 7)
        after = {p.relative_to(self.repo) for p in self.repo.rglob('*') if '.git' not in p.parts}
        self.assertTrue(all(p.parts[0] == '.project-local' for p in after - before))
        self.assertFalse((self.repo / '.hermes').exists())

    def test_successful_run_is_finished_with_released_lease_and_output_summary(self):
        command = self.command()
        command[-1] = 'print("finished-output-marker")'
        result = subprocess.run([sys.executable, '-B', str(LAUNCHER), '--root', str(self.repo),
                                 '--run-id', 'successful-run', '--task', 'fixture-task', '--',
                                 *command[6:]], env=self.env, capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        run = next(self.repo.glob('.project-local/runs/*/successful-run'))
        metadata = json.loads((run / 'run-metadata.json').read_text(encoding='utf-8'))
        self.assertEqual(metadata['task'], {'name': 'fixture-task', 'regenerable': True})
        self.assertEqual(metadata['status'], 'finished')
        self.assertEqual(metadata['retention'], 'REGENERABLE_RUN_SCRATCH')
        self.assertTrue(metadata['automatic_deletion'])
        self.assertEqual(metadata['lease']['state'], 'released')
        self.assertEqual(metadata['exit_code'], 0)
        self.assertEqual(metadata['output']['lines'], 1)
        self.assertIn('finished-output-marker', metadata['output']['tail'])
        self.assertRegex(metadata['output']['sha256'], '^[0-9a-f]{64}$')
        ledger = json.loads((self.repo / '.project-local/task-runtime/run-ledger.json').read_text(encoding='utf-8'))
        entry = next(iter(ledger['runs'].values()))
        self.assertEqual(entry['status'], 'finished')
        self.assertEqual(entry['retention'], 'REGENERABLE_RUN_SCRATCH')
        self.assertEqual(entry['lease_state'], 'released')
        self.assertEqual(entry['task'], {'name': 'fixture-task', 'regenerable': True})

    def test_source_mutation_invalidates_successful_child(self):
        command = self.command()
        command[-1] = 'from pathlib import Path; Path("changed.py").write_text("fixture = 1\\n"); print("child passed")'
        result = subprocess.run(command, env=self.env, capture_output=True)
        self.assertEqual(result.returncode, 3, result.stderr)
        receipt_path = next(self.repo.glob('.project-local/runs/*/*/artifacts/execution.json'))
        receipt = json.loads(receipt_path.read_text(encoding='utf-8'))
        self.assertEqual(receipt['child_exit_code'], 0)
        self.assertEqual(receipt['status'], 'INVALIDATED')
        self.assertFalse(receipt['source_consistent'])
        self.assertEqual(receipt['command'], command[6:])
        self.assertIn('child passed', Path(receipt['log']).read_text(encoding='utf-8'))

    def test_batch_entrypoint_is_wrapped_for_windows(self):
        command = ['scripts/ci/cargo_test.bat', '-p', 'archeaxis-api', '--offline']
        prepared = dev._prepare_child_command(command)
        if os.name == 'nt':
            self.assertEqual(prepared[:2], ['cmd.exe', '/d'])
            self.assertEqual(prepared[2], '/c')
            self.assertIn('cargo_test.bat', prepared[3])
        else:
            self.assertEqual(prepared, command)

    def test_batch_entrypoint_resolves_cargo_home_with_delayed_expansion(self):
        """The Rust entry point must find cargo from ARCHEAXIS_RUST_TOOLCHAINS alone.

        A %CARGO_HOME% reference inside the same parenthesised block is expanded
        when the block is parsed, before the line that sets it has run, so PATH
        became "\\bin;<old PATH>" and the script's own `where cargo` check could
        never pass for its documented primary usage.
        """
        script = (
            Path(__file__).resolve().parents[2] / 'scripts/ci/cargo_test.bat'
        ).read_text(encoding='utf-8')
        start = script.index('if defined ARCHEAXIS_RUST_TOOLCHAINS')
        block = script[start : script.index('\n)\n', start)]

        self.assertIn('set "PATH=!CARGO_HOME!\\bin;%PATH%"', block)
        self.assertNotIn('set "PATH=%CARGO_HOME%', block)

    def test_concurrent_runs_do_not_share_tmp(self):
        children = [subprocess.Popen(self.command(), env=self.env, stdout=subprocess.PIPE,
                                    stderr=subprocess.PIPE) for _ in range(2)]
        for child in children:
            _, stderr = child.communicate(timeout=30)
            self.assertEqual(child.returncode, 0, stderr)
        proofs = list(self.repo.glob('.project-local/runs/*/*/tmp/proof.txt'))
        self.assertEqual(len(proofs), 2)
        self.assertNotEqual(proofs[0].parent, proofs[1].parent)

    def test_launcher_pins_actual_python_for_cross_language_workers(self):
        command = self.command()
        command[-1] = ('import os,sys,pathlib; '
                       'assert pathlib.Path(os.environ.get("ARCHEAXIS_PYTHON", "missing")) == pathlib.Path(sys.executable)')
        result = subprocess.run(command, env=self.env, capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_absolute_script_imports_project_modules_without_inherited_pythonpath(self):
        """Absolute script entry points resolve only the current checkout modules."""
        for package in ('app', 'scripts', 'shared'):
            package_dir = self.repo / package
            package_dir.mkdir()
            (package_dir / '__init__.py').write_text('', encoding='utf-8')
        foreign = self.repo / 'foreign-pythonpath'
        foreign.mkdir()
        (foreign / 'shared.py').write_text('raise AssertionError("foreign module used")\n', encoding='utf-8')
        script = self.repo / 'absolute-entrypoint.py'
        script.write_text(
            'import app, os, pathlib, scripts, shared\n'
            'root = pathlib.Path.cwd().resolve()\n'
            'assert pathlib.Path(app.__file__).resolve().is_relative_to(root)\n'
            'assert pathlib.Path(scripts.__file__).resolve().is_relative_to(root)\n'
            'assert pathlib.Path(shared.__file__).resolve().is_relative_to(root)\n'
            '(pathlib.Path(os.environ["TMP"]) / "imports-proof.txt").write_text("ok")\n',
            encoding='utf-8',
        )
        child_env = dict(self.env)
        child_env['PYTHONPATH'] = str(foreign)
        result = subprocess.run(
            [sys.executable, '-B', str(LAUNCHER), '--root', str(self.repo), '--',
             sys.executable, '-B', str(script)],
            env=child_env, capture_output=True,
        )
        self.assertEqual(
            result.returncode, 0,
            result.stderr.decode(errors='replace') + result.stdout.decode(errors='replace'),
        )
        self.assertTrue(list(self.repo.glob('.project-local/runs/*/*/tmp/imports-proof.txt')))

    def test_cargo_mutable_cache_is_routed_to_project_root(self):
        values = dev.environment(dev.layout(self.repo, 'cargo-cache'))
        self.assertEqual(values.get('CARGO_HOME'), str(self.repo / '.project-local/cache/cargo'))

    def test_main_cargo_target_matches_bare_cargo_without_worktree_collision(self):
        import tomllib

        config = tomllib.loads((LAUNCHER.parents[2] / '.cargo/config.toml').read_text())
        main = dev.environment(dev.layout(self.repo, 'main-cargo'))
        self.assertEqual(Path(main['CARGO_TARGET_DIR']),
                         self.repo / config['build']['target-dir'])
        linked = self.repo / '.project-local/worktrees/cargo-linked'
        self.run_git('worktree', 'add', '--detach', str(linked))
        other = dev.environment(dev.layout(linked, 'linked-cargo'))
        self.assertNotEqual(main['CARGO_TARGET_DIR'], other['CARGO_TARGET_DIR'])
        self.assertTrue(Path(other['CARGO_TARGET_DIR']).is_relative_to(
            self.repo / '.project-local/build'))
        self.assertFalse((linked / '.project-local').exists())

    def test_nuget_child_overrides_foreign_caches_and_reuses_only_cache(self):
        names = ('NUGET_PACKAGES', 'NUGET_HTTP_CACHE_PATH',
                 'NUGET_PLUGINS_CACHE_PATH', 'NUGET_SCRATCH')
        child_env = dict(self.env)
        child_env.update({name: str(self.repo / 'foreign-cache') for name in names})
        command = self.command()
        command[-1] = (
            'import json,os,pathlib; '
            f'names={names!r}; '
            'root=pathlib.Path(os.environ["ARCHEAXIS_DEV_ROOT"]); '
            'run=pathlib.Path(os.environ["ARCHEAXIS_RUN_ROOT"]); '
            'values={name:os.environ[name] for name in names}; '
            'assert all(pathlib.Path(value).is_relative_to(root) for value in values.values()); '
            'assert pathlib.Path(values["NUGET_SCRATCH"]).is_relative_to(run/"tmp"); '
            '(run/"artifacts"/"nuget-paths.json").write_text(json.dumps(values))'
        )
        for _ in range(2):
            result = subprocess.run(command, env=child_env, capture_output=True)
            self.assertEqual(result.returncode, 0, result.stderr or result.stdout)
        receipts = list(self.repo.glob('.project-local/runs/*/*/artifacts/nuget-paths.json'))
        self.assertEqual(len(receipts), 2)
        first, second = [json.loads(path.read_text()) for path in receipts]
        for name in names[:-1]:
            self.assertEqual(first[name], second[name])
        self.assertNotEqual(first['NUGET_SCRATCH'], second['NUGET_SCRATCH'])
        self.assertFalse((self.repo / 'foreign-cache').exists())

    def test_linked_worktree_uses_owner_root_with_separate_identity(self):
        linked = self.repo / '.project-local/worktrees/linked'
        self.run_git('worktree', 'add', '--detach', str(linked))
        a, b = dev.layout(self.repo), dev.layout(linked)
        self.assertEqual(a['dev'], b['dev'])
        self.assertNotEqual(a['run'].parent, b['run'].parent)
        result = subprocess.run(self.command(root=linked), env=self.env, capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertFalse((linked / '.project-local').exists())

    def test_unignored_root_rejected_before_write(self):
        (self.repo / '.gitignore').write_text('', encoding='utf-8')
        with self.assertRaisesRegex(ValueError, 'Git-ignored'):
            dev.layout(self.repo)
        self.assertFalse((self.repo / '.project-local').exists())

    def test_override_escape_and_run_traversal_rejected(self):
        with patch.dict(os.environ, {'ARCHEAXIS_DEV_ROOT': str(self.repo.parent)}), self.assertRaises(ValueError):
            dev.layout(self.repo)
        with self.assertRaisesRegex(ValueError, 'run ID'):
            dev.layout(self.repo, '../escape')

    def test_run_id_cannot_be_reused(self):
        paths = dev.layout(self.repo, 'same-run')
        dev.prepare(paths)
        with self.assertRaises(FileExistsError):
            dev.prepare(paths)

    def test_symlink_or_junction_cannot_redirect_root(self):
        target = self.repo / 'redirected'
        target.mkdir()
        link = self.repo / '.project-local'
        if os.name == 'nt':
            result = subprocess.run(['cmd', '/c', 'mklink', '/J', str(link), str(target)],
                                    capture_output=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            def cleanup_junction():
                try:
                    os.rmdir(link)
                except OSError:
                    pass
            self.addCleanup(cleanup_junction)
        else:
            link.symlink_to(target, target_is_directory=True)
        with self.assertRaisesRegex(ValueError, 'linked development path'):
            dev.layout(self.repo)
        self.assertEqual(list(target.iterdir()), [])

    def test_subdirectory_caller_rejected(self):
        child = self.repo / 'child'
        child.mkdir()
        with self.assertRaisesRegex(ValueError, 'exact Git worktree'):
            dev.layout(child)

    def test_artifact_directory_allocates_distinct_children_in_owned_run(self):
        first = dev.artifact_directory(self.repo, 'probe')
        second = dev.artifact_directory(self.repo, 'probe')
        run = Path(os.environ['ARCHEAXIS_RUN_ROOT'])
        self.assertNotEqual(first, second)
        self.assertEqual(first.parent, run / 'artifacts' / 'probe')
        self.assertEqual(second.parent, first.parent)
        self.assertTrue(first.is_dir() and second.is_dir())

    def test_artifact_directory_rejects_traversal_before_allocating_run(self):
        for name in ('../escape', '/absolute', 'two/parts', '.zcode', ''):
            with self.subTest(name=name), self.assertRaises(ValueError):
                dev.artifact_directory(self.repo, name)
        self.assertFalse((self.repo / '.project-local').exists())

    def test_artifact_directory_rejects_foreign_run(self):
        foreign = self.repo / 'foreign-run'
        foreign.mkdir()
        with patch.dict(os.environ, {'ARCHEAXIS_RUN_ROOT': str(foreign)}), self.assertRaises(ValueError):
            dev.artifact_directory(self.repo, 'probe')
        self.assertEqual(list(foreign.iterdir()), [])

    def test_state_path_is_stable_without_creating_files(self):
        first = dev.state_path(self.repo, 'batch', 'source.jsonl')
        second = dev.state_path(self.repo, 'batch', 'source.jsonl')
        self.assertEqual(first, second)
        self.assertTrue(first.is_relative_to(self.repo / '.project-local' / 'state'))
        self.assertFalse((self.repo / '.project-local').exists())
        for name in ('../escape', '/absolute', 'two/parts', '..'):
            with self.subTest(name=name), self.assertRaises(ValueError):
                dev.state_path(self.repo, 'batch', name)

    def test_interrupted_output_stops_owned_child_and_records_cancelled(self):
        child = Mock()
        child.stdout.__iter__ = Mock(side_effect=KeyboardInterrupt)
        with patch.object(sys, 'argv', self.command()[3:]), \
             patch.object(dev.subprocess, 'Popen', return_value=child), \
             patch.object(dev, 'stop_owned_process') as stop, \
             patch.object(dev, 'git', return_value='a' * 40), \
             patch.object(dev, 'layout', return_value={
                 'root': self.repo, 'run': self.repo / 'run',
                 'artifacts': self.repo / 'artifacts', 'logs': self.repo / 'logs'}), \
             patch.object(dev, 'prepare', return_value={}):
            (self.repo / 'artifacts').mkdir()
            (self.repo / 'logs').mkdir()
            self.assertEqual(dev.main(), 130)
        stop.assert_called_once_with(child)
        receipt = json.loads((self.repo / 'artifacts/execution.json').read_text())
        self.assertEqual(receipt['exit_code'], 130)
        self.assertTrue(receipt['cancelled'])

    @unittest.skipUnless(os.name == 'nt', 'Windows process-tree verification')
    def test_windows_cleanup_reaps_grandchild_and_preserves_unrelated_process(self):
        import ctypes
        from ctypes import wintypes

        kernel = ctypes.WinDLL('kernel32', use_last_error=True)
        kernel.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
        kernel.OpenProcess.restype = wintypes.HANDLE
        kernel.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
        kernel.WaitForSingleObject.restype = wintypes.DWORD
        kernel.CloseHandle.argtypes = [wintypes.HANDLE]
        sleeper = [sys.executable, '-B', '-c', 'import time; time.sleep(120)']
        outsider = subprocess.Popen(sleeper, creationflags=subprocess.CREATE_NO_WINDOW)
        parent = subprocess.Popen(
            [sys.executable, '-B', '-c',
             'import subprocess,sys,time; '
             'p=subprocess.Popen([sys.executable,"-B","-c","import time; time.sleep(120)"]); '
             'print(p.pid,flush=True); time.sleep(120)'],
            stdout=subprocess.PIPE, text=True, creationflags=subprocess.CREATE_NO_WINDOW)
        handle = None
        try:
            grandchild_pid = int(parent.stdout.readline())
            handle = kernel.OpenProcess(0x100000, False, grandchild_pid)
            self.assertTrue(handle)
            self.assertEqual(kernel.WaitForSingleObject(handle, 0), 258)
            dev.stop_owned_process(parent)
            self.assertIsNotNone(parent.poll())
            self.assertEqual(kernel.WaitForSingleObject(handle, 5000), 0)
            self.assertIsNone(outsider.poll())
        finally:
            dev.stop_owned_process(parent)
            dev.stop_owned_process(outsider)
            parent.stdout.close()
            if handle:
                kernel.CloseHandle(handle)

    def test_cleanup_failure_is_not_recorded_as_successful_cancellation(self):
        child = Mock()
        child.stdout.__iter__ = Mock(side_effect=KeyboardInterrupt)
        with patch.object(sys, 'argv', self.command()[3:]), \
             patch.object(dev.subprocess, 'Popen', return_value=child), \
             patch.object(dev, 'stop_owned_process', side_effect=RuntimeError('denied')), \
             patch.object(dev, 'git', return_value='a' * 40), \
             patch.object(dev, 'layout', return_value={
                 'root': self.repo, 'run': self.repo / 'run',
                 'artifacts': self.repo / 'artifacts', 'logs': self.repo / 'logs'}), \
             patch.object(dev, 'prepare', return_value={}):
            (self.repo / 'artifacts').mkdir()
            (self.repo / 'logs').mkdir()
            with self.assertRaisesRegex(RuntimeError, 'cleanup failed'):
                dev.main()
        receipt = json.loads((self.repo / 'artifacts/execution.json').read_text())
        self.assertEqual(receipt['exit_code'], 1)
        self.assertEqual(receipt['owned_process_cleanup'], 'failed')


if __name__ == '__main__':
    unittest.main()
