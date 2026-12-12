#!/usr/bin/env python3
"""UserPromptSubmit: 질문 턴이면 플래그를 세운다.

질문 턴(지시어 없이 묻기만 한 메시지)에는 pre-guard.py 가 블로그 글 수정을 막는다.
"""
import json
import os
import re
import sys

FLAG = os.path.join(os.environ.get("CLAUDE_PROJECT_DIR", "."), ".claude", ".question-turn")
QUESTION = re.compile(r"\?|왜|뭐|뭔|뭘|냐\s*$|니\s*$|어떻게|맞아")
# "왜 이미지는 안넣냐?", "왜 안 고쳤냐"처럼 안 한 걸 따지는 말은 하라는 뜻이다.
DIRECTIVE = re.compile(
    r"(해라|해|안\s*하|하냐고|하라고|하라니까|고쳐|지워|지우|넣어|넣자|빼|삭제|바꿔|바꾸|써|올려|푸시|강화|다시\s*$|다시\s*(?:해|써|만들|고쳐)|만들어|추가|수정"
    r"|안\s*[가-힣]{1,4}(?:냐|니)\b|안\s*[가-힣]{1,4}(?:냐|니)\s*\?"
    # "왜 다 뺐어?", "왜 지웠어?"처럼 한 일을 따지는 말은 되돌리라는 뜻이다.
    r"|왜[^?]{0,20}(?:뺐|지웠|없앴|날렸|줄였|바꿨)어)"
)


def main():
    try:
        data = json.load(sys.stdin)
    except Exception:
        data = {}
    prompt = (data.get("prompt") or "").strip()
    is_question = bool(QUESTION.search(prompt)) and not DIRECTIVE.search(prompt)
    try:
        if is_question:
            open(FLAG, "w").close()
        elif os.path.exists(FLAG):
            os.remove(FLAG)
    except Exception:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
