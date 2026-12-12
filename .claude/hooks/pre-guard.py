#!/usr/bin/env python3
"""PreToolUse (Write|Edit|Bash): 블로그 글 수정 규칙을 강제한다.

1. Bash 로 src/content/blog 글을 고치면 막는다 (슬롭 훅을 비켜 가기 때문).
2. 질문 턴(prompt-gate.py 의 플래그)에는 블로그 글 수정을 막는다.
"""
import json
import os
import re
import sys

FLAG = os.path.join(os.environ.get("CLAUDE_PROJECT_DIR", "."), ".claude", ".question-turn")
BLOG = re.compile(r"src/content/blog/")
BASH_WRITE = re.compile(r"open\([^)]*['\"][wa]['\"]|\.write\(|sed\s+-i|\btee\b|>\s*\S*src/content/blog|perl\s+-[pi]")


def block(msg):
    print(msg, file=sys.stderr)
    return 2


def main():
    try:
        data = json.load(sys.stdin)
    except Exception:
        return 0
    tool = data.get("tool_name")
    ti = data.get("tool_input") or {}
    if tool == "Bash":
        cmd = ti.get("command") or ""
        if BLOG.search(cmd) and BASH_WRITE.search(cmd):
            return block("[글 수정 규칙] 블로그 글은 Bash(python, sed 등)로 고치지 않는다. Edit/Write 도구로 고쳐서 슬롭 훅을 거쳐라.")
        return 0
    path = ti.get("file_path") or ""
    if BLOG.search(path) and os.path.exists(FLAG):
        return block("[글 수정 규칙] 이번 사용자 메시지는 질문이다. 파일을 고치지 말고 답만 하라. 고칠 게 있으면 수정안을 보여 주고 고르게 하라.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
