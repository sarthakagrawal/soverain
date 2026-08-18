#define _GNU_SOURCE

#include <ctype.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/prctl.h>
#include <sys/stat.h>
#include <unistd.h>

#ifndef CODEX_MODEL
#define CODEX_MODEL "gpt-5.6-sol"
#endif

#ifndef CODEX_REASONING_EFFORT
#define CODEX_REASONING_EFFORT "xhigh"
#endif

#ifndef CODEX_EXECUTABLE
#define CODEX_EXECUTABLE "/opt/soverain-toolchain/npm-global/bin/codex"
#endif

#define CANDIDATE_PREFIX "/var/lib/soverain-build/candidates/"
#define JOB_PREFIX "/var/lib/soverain-build/jobs/"
#define MAX_CREDENTIAL_BYTES 16384

static void die(const char *message) {
  fprintf(stderr, "soverain-codex-launcher: %s\n", message);
  exit(65);
}

static int valid_job_id(const char *value) {
  size_t length = strlen(value);
  if (length == 0 || length > 64 || !isalnum((unsigned char)value[0])) return 0;
  for (size_t index = 1; index < length; index += 1) {
    unsigned char character = (unsigned char)value[index];
    if (!(isalnum(character) || character == '.' || character == '_' || character == '-')) return 0;
  }
  return 1;
}

static void require_contained_realpath(const char *path, const char *prefix, char output[PATH_MAX]) {
  if (realpath(path, output) == NULL) die("required path does not resolve");
  size_t prefix_length = strlen(prefix);
  if (strncmp(output, prefix, prefix_length) != 0 || output[prefix_length] == '\0') {
    die("resolved path escapes its fixed containment root");
  }
}

static void read_credential(char output[MAX_CREDENTIAL_BYTES + 1]) {
  const int descriptor = 3;
  struct stat metadata;
  if (fstat(descriptor, &metadata) != 0 || !(S_ISFIFO(metadata.st_mode) || S_ISREG(metadata.st_mode))) {
    die("Codex credential pipe is missing");
  }

  ssize_t total = 0;
  while (total < MAX_CREDENTIAL_BYTES) {
    ssize_t count = read(descriptor, output + total, MAX_CREDENTIAL_BYTES - (size_t)total);
    if (count < 0) {
      if (errno == EINTR) continue;
      die("cannot read the Codex credential");
    }
    if (count == 0) break;
    total += count;
  }
  char overflow;
  if (total == MAX_CREDENTIAL_BYTES && read(descriptor, &overflow, 1) != 0) {
    die("Codex credential is too large");
  }
  close(descriptor);

  while (total > 0 && (output[total - 1] == '\n' || output[total - 1] == '\r')) total -= 1;
  output[total] = '\0';
  if (total < 16) die("Codex credential is empty or implausibly short");
}

int main(int argc, char **argv) {
  if (argc != 2 || !valid_job_id(argv[1])) die("expected one validated job identifier");

  char candidate_path[PATH_MAX];
  char candidate_realpath[PATH_MAX];
  char job_path[PATH_MAX];
  char job_realpath[PATH_MAX];
  char prompt_path[PATH_MAX];
  char output_path[PATH_MAX];

  if (snprintf(candidate_path, sizeof(candidate_path), CANDIDATE_PREFIX "%s", argv[1]) >= (int)sizeof(candidate_path)) {
    die("candidate path is too long");
  }
  if (snprintf(job_path, sizeof(job_path), JOB_PREFIX "%s", argv[1]) >= (int)sizeof(job_path)) {
    die("job path is too long");
  }
  require_contained_realpath(candidate_path, CANDIDATE_PREFIX, candidate_realpath);
  require_contained_realpath(job_path, JOB_PREFIX, job_realpath);

  if (snprintf(prompt_path, sizeof(prompt_path), "%s/prompt.md", job_realpath) >= (int)sizeof(prompt_path) ||
      snprintf(output_path, sizeof(output_path), "%s/output/final.md", job_realpath) >= (int)sizeof(output_path)) {
    die("job artifact path is too long");
  }

  int prompt_descriptor = open(prompt_path, O_RDONLY | O_CLOEXEC | O_NOFOLLOW);
  if (prompt_descriptor < 0) die("cannot open the root-owned job prompt");
  struct stat prompt_metadata;
  if (fstat(prompt_descriptor, &prompt_metadata) != 0 || !S_ISREG(prompt_metadata.st_mode)) {
    close(prompt_descriptor);
    die("job prompt is not a regular file");
  }
  if (dup2(prompt_descriptor, STDIN_FILENO) < 0) {
    close(prompt_descriptor);
    die("cannot attach the job prompt to Codex stdin");
  }
  close(prompt_descriptor);

  char credential[MAX_CREDENTIAL_BYTES + 1];
  read_credential(credential);

  const char *foreign_credentials[] = {
    "ANTHROPIC_API_KEY", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY",
    "AZURE_OPENAI_API_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY",
    "OPENAI_API_KEY", "OPENROUTER_API_KEY", NULL
  };
  for (size_t index = 0; foreign_credentials[index] != NULL; index += 1) {
    unsetenv(foreign_credentials[index]);
  }
  if (setenv("CODEX_API_KEY", credential, 1) != 0) die("cannot install the scoped Codex credential");
  memset(credential, 0, sizeof(credential));

  /* Same-UID child processes must not inspect the parent Codex environment. */
  if (prctl(PR_SET_DUMPABLE, 0, 0, 0, 0) != 0) die("cannot make the Codex process non-dumpable");
  if (chdir(candidate_realpath) != 0) die("cannot enter the candidate workspace");

  char effort_override[128];
  char review_override[160];
  if (snprintf(effort_override, sizeof(effort_override), "model_reasoning_effort=\"%s\"", CODEX_REASONING_EFFORT) >= (int)sizeof(effort_override) ||
      snprintf(review_override, sizeof(review_override), "review_model=\"%s\"", CODEX_MODEL) >= (int)sizeof(review_override)) {
    die("compiled Codex configuration is invalid");
  }

  char *const codex_argv[] = {
    "codex",
    "exec",
    "--strict-config",
    "--model", CODEX_MODEL,
    "--config", effort_override,
    "--config", review_override,
    "--config", "model_provider=\"openai\"",
    "--config", "approval_policy=\"never\"",
    "--config", "sandbox_workspace_write.network_access=false",
    "--config", "shell_environment_policy.inherit=\"none\"",
    "--config", "shell_environment_policy.ignore_default_excludes=false",
    "--config", "shell_environment_policy.set={PATH=\"/usr/local/bin:/usr/bin:/bin\",HOME=\"/tmp/soverain-agent-home\",SOVERAIN_HOME=\"/tmp/soverain-home\",LANG=\"C.UTF-8\",LC_ALL=\"C.UTF-8\"}",
    "--sandbox", "workspace-write",
    "--ephemeral",
    "--json",
    "--output-last-message", output_path,
    "--cd", candidate_realpath,
    "-",
    NULL
  };

  execv(CODEX_EXECUTABLE, codex_argv);
  die("cannot execute the pinned Codex CLI");
}
