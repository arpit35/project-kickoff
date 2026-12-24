# restorecheck, what it has to do

1. Know several backup repositories (restic, borg, plain tar on S3), each with a name, in one config file.
2. Restore test: restore a chosen snapshot into a temporary folder, check it, and clean up, also when it fails or I press Ctrl-C.
3. Checksum check: compare the restored files with the checksums we store at backup time.
4. Sampling: for big repositories restore only a random part, with a seed so that I can repeat the same run.
5. Report of a run as text for me and as JSON for our monitoring.
6. Schedule: run by itself as a daemon with a cron expression per repository. We also have machines where only systemd timers are allowed.
7. Notify by mail and by webhook when a check fails, and once when it is good again. Not every time.
8. Exit codes that scripts can trust: 0 good, 1 a check failed, 2 my config is wrong, 3 the repository can't be reached.
9. Retention check: warn when the newest snapshot is older than the policy of the repository says.

It must never write to the backup repository. Passwords come from the environment or a file, never from the config itself.
