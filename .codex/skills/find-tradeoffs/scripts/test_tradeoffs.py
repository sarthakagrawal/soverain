from __future__ import annotations

import hashlib
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest


CLI = Path(__file__).with_name("tradeoffs.py")
SOURCE_ROOT = Path(__file__).resolve().parents[4]
SLUG = "protected-dirty-baseline-reconciliation"


class PlanReviseIntegrationTest(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        self.repo = Path(self.temporary.name)
        self.run_git("init", "-q")
        self.run_git("config", "user.name", "Tradeoff Test")
        self.run_git("config", "user.email", "tradeoff-test@example.invalid")
        shutil.copytree(SOURCE_ROOT / "genAI-tradeoffs", self.repo / "genAI-tradeoffs")
        self.run_git("add", "--", "genAI-tradeoffs")
        self.run_git("commit", "-q", "-m", "test fixture")
        self.plan = (
            self.repo
            / "genAI-tradeoffs"
            / "proposed_plans"
            / f"{SLUG}.md"
        )

    def tearDown(self) -> None:
        self.temporary.cleanup()

    def run_git(self, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            ["git", "-C", str(self.repo), *args],
            check=True,
            text=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )

    def run_cli(
        self, replacement: Path, expected: str
    ) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [
                sys.executable,
                str(CLI),
                "--project",
                str(self.repo),
                "plan",
                "revise",
                SLUG,
                str(replacement),
                "--expected-sha256",
                expected,
            ],
            check=False,
            text=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )

    def replacement(self, content: str) -> Path:
        path = self.repo / "replacement.md"
        path.write_text(content, encoding="utf-8")
        return path

    def current_digest(self) -> str:
        return hashlib.sha256(self.plan.read_bytes()).hexdigest()

    def test_revises_exact_plan_and_commits_only_that_path(self) -> None:
        replacement = self.replacement("# Revised plan\n\nConsent-bound.\n")
        result = self.run_cli(replacement, self.current_digest())

        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.plan.read_bytes(), replacement.read_bytes())
        changed = self.run_git("show", "--pretty=format:", "--name-only", "HEAD")
        self.assertEqual(
            changed.stdout.strip(),
            f"genAI-tradeoffs/proposed_plans/{SLUG}.md",
        )
        subject = self.run_git("log", "-1", "--format=%s")
        self.assertEqual(subject.stdout.strip(), f"find-tradeoffs: revise plan for {SLUG}")

    def test_rejects_stale_expected_digest_without_changing_plan(self) -> None:
        before = self.plan.read_bytes()
        result = self.run_cli(self.replacement("# Revised plan\n"), "0" * 64)

        self.assertEqual(result.returncode, 2)
        self.assertIn("plan digest changed", result.stderr)
        self.assertEqual(self.plan.read_bytes(), before)
        self.assertEqual(self.run_git("rev-list", "--count", "HEAD").stdout.strip(), "1")

    def test_rejects_dirty_managed_plan_even_when_digest_matches(self) -> None:
        self.plan.write_text("# Locally changed plan\n", encoding="utf-8")
        result = self.run_cli(
            self.replacement("# Replacement\n"),
            self.current_digest(),
        )

        self.assertEqual(result.returncode, 2)
        self.assertIn("pre-existing changes", result.stderr)
        self.assertEqual(self.plan.read_text(encoding="utf-8"), "# Locally changed plan\n")
        self.assertEqual(self.run_git("rev-list", "--count", "HEAD").stdout.strip(), "1")

    def test_unchanged_bytes_create_no_commit(self) -> None:
        result = self.run_cli(self.plan, self.current_digest())

        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("unchanged; no commit created", result.stdout)
        self.assertEqual(self.run_git("rev-list", "--count", "HEAD").stdout.strip(), "1")


if __name__ == "__main__":
    unittest.main()
