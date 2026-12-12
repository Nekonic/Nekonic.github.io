#!/usr/bin/env python3
"""블로그 글 슬롭 검사 훅 (PostToolUse: Write|Edit).

src/content/blog/*.md 에 새로 쓴 텍스트(Write 의 content, Edit 의 new_string)만 검사한다.
Edit 의 new_string 에 남겨 둔 글쓴이 원문도 같이 검사되므로, 원문이 걸리면 고치지 않고 둔다.
걸리면 exit 2 + stderr 로 줄과 규칙을 돌려줘서 고치게 만든다.
규칙은 .claude/skills/blog-writing/SKILL.md 5절 "슬롭: 쓰지 말 것" 표와
references/incident-report.md, references/investigation.md 의 슬롭 표를 따른다.
감정·강조 규칙은 원본에 없는 걸 막는 용도라, 글쓴이가 실제로 말한 표현이면 그대로 둬도 된다.
"""
import json
import re
import sys

RULES = [
    # (규칙 이름, 정규식, 고치는 법)
    ("정리·해석 한 줄로 끝내기", re.compile(r"(셈이다|뜻이다|이유다|것이다|점이다|때문이다)[.!]?\s*$"),
     "해석 문장을 빼거나, 겪은 일·사실로 끝낸다"),
    ("정리·해석 한 줄로 끝내기", re.compile(r"라는 점이|점이 (새로웠다|인상 깊었다|흥미로웠다)"),
     "해석 문장을 빼거나, 겪은 일·사실로 끝낸다"),
    ("예고·요약 문장", re.compile(r"^(정리하면|요약하면|결론적으로|결국)\b|다음 (편|글)에서 (다룬다|이어서)|이어서 다룬다"),
     "빼거나 '다음에는 ~해 볼 생각이다'"),
    ("지어낸 감정·강조", re.compile(r"[가-힣]에야\b|제일 눈에 띄|가장 눈에 띄|솔직히|꽤 충격|좀 무서웠|와닿지 않"),
     "원본에 없는 강조·감정은 넣지 않는다 (글쓴이가 실제로 말한 표현이면 그대로 둔다)"),
    ("줄임말 가운뎃점", re.compile(r"[가-힣]·[가-힣]"),
     "'A와 B', 'A하고 B' 처럼 풀어 쓴다"),
    ("모호한 헤지", re.compile(r"(으)?로 보인다|추정된다|(으)?로 추정|것으로 보|(불확실)|인 듯하다"),
     "교차 확인해서 단정하거나, 확인 안 되면 뺀다"),
    ("번역투", re.compile(r"짚고 |짚어 |으로의 |에 있어서|를 둔다|에 묶인다"),
     "우리말 순서로 다시 쓴다"),
    ("다듬은 글말", re.compile(r"검증 없이 신뢰|비정상으로 봤|관찰하는 |단단해도"),
     "평소 말로: '그냥 믿고', '이상한 줄 알았다', '지켜보는'"),
    ("글 쓰는 과정 설명", re.compile(r"미션이 (나왔|주어졌)|(기준으로|보고|참고해서?) 정리했다|참고했다[.]?\s*$|그대로 옮겼다|(을|를) 붙였다[.]?\s*$|사건을 골랐다"),
     "지운다. 출처는 참고 자료에만"),
    ("원본에 없는 추론·판단", re.compile(r"만으로는 .*(설명되지|알 수 없)|했어도 .*(것 같다|수 있었)|반대로 .*(뜻|셈)|같은 이유인 것 같|하나가 겹치|(두|세|네) 가지가 겹"),
     "지운다. 판단은 글쓴이가 말한 것만"),
    ("명사+이다로 툭 끝내기", re.compile(r"(된|한|던) (일|것)이다[.]?\s*$|(파일|코드|바이트코드|구조|부분|방식)(이)?다[.]?\s*$|이 부분이다"),
     "서술어로: '~에 있었다', '~로 되어 있다'"),
    ("예고·강조 문장", re.compile(r"(빠진|놓친|남은) (게|것이|점이) 있다[.]?\s*$|흔적도 남기지"),
     "지우거나 사실만 남긴다"),
    ("지어낸 감정", re.compile(r"어이없|황당|아쉬웠|씁쓸|놀라웠|인상적"),
     "원본에 없는 감정은 넣지 않는다 (글쓴이가 실제로 말한 감정이면 그대로 둔다)"),
    # '것' 기준: 이름이 있는 대상을 '것'으로 받거나, 결론·부정 대조·분열문으로 쓰면 걸린다.
    # "평문으로 유출된 것과 같은", "~것 같다"는 걸리지 않는다.
    ("'~것'으로 뭉개기", re.compile(r"[가-힣]\s(?:것|건|게)(?:도|은|이)?\s+[^.\n]{0,30}?때문이(?:다|었다)"),
     "'것'이 가리키는 걸 이름으로: '입력이 안 됐던 것도 이것 때문이었다' → '그래서 입력도 안 됐다'"),
    ("'~건 아니고' 부정 대조", re.compile(r"[가-힣]\s(?:것은|건|게)\s아니(?:고|다|었다|지만)"),
     "일어난 사실을 바로: '띄운 건 아니고' → '띄우지 않았고'"),
    ("'~것은 ~이다' 분열문", re.compile(r"(?:중요한|핵심인|문제인|흥미로운|인상\s?깊었던|주목할|놀라운|새로웠던|아쉬운)\s(?:것|건)은?\s"),
     "'X가 Y하다'로: '중요한 것은 꾸준함이다' → '꾸준함이 가장 중요하다'"),
    ("'~다는 것이다' 부연", re.compile(r"[다라]는\s?(?:것|거|뜻|점)이(?:다|었다)(?=[.\s]|$)"),
     "'것이다'를 빼고 동사로 끝낸다: '신뢰한다는 것이다' → '신뢰한다'"),
]
# 조사 글(Incident Report)에만 거는 규칙: references/investigation.md 슬롭 표.
# 기술 정리의 "10진수로 바꾸면", "nCr로 계산하면" 같은 문장은 괜찮다.
INVESTIGATION_RULES = [
    ("내 계산·환산", re.compile(r"계산하면|(으로|로) (바꾸면|환산하면)|정확히 맞는다"),
     "출처에 있는 숫자만 쓴다"),
    ("출처 흐리기", re.compile(r"분석들(을 보면|에 따르면|에는)|여러 분석|\d+\s*(년|일|개|시간) 가까이"),
     "저장소 이름과 원문 숫자를 그대로"),
]
# 제목 끝을 '~것'으로 맺기: "확인한 것", "아직 모르는 것"
HEADING_GEOT = re.compile(r"(것|거)\s*$")
# 조사 글(Incident Report)에서 쓰지 않는 출처
NEWS = re.compile(r"boannews|bleepingcomputer|sentv|ekn\.kr|mediapen|newdaily|tistory|blog\.naver|velog|brunch|news\.|/news/")
# `코드`(한글 뜻풀이) 또는 용어(한글 뜻풀이)
PAREN = re.compile(r"(`[^`]+`|[A-Za-z0-9가-힣]+)\(([가-힣][^()]{2,})\)")
PAREN_OK = re.compile(r"^(KST|UTC|공지 기준|\d|예:|예시|선택|필수)")


def is_guess(line: str, pos: int) -> bool:
    """'것이다' 앞 글자가 받침 ㄹ(올, 할, 될)이면 추측 표현으로 본다."""
    prev = line[:pos].rstrip()
    if not prev:
        return False
    c = prev[-1]
    return "가" <= c <= "힣" and (ord(c) - 0xAC00) % 28 == 8


def body_lines(text: str):
    lines = text.split("\n")
    i = 0
    if lines and lines[0].strip() == "---":
        for j in range(1, len(lines)):
            if lines[j].strip() == "---":
                i = j + 1
                break
    in_code = False
    for n in range(i, len(lines)):
        line = lines[n]
        if line.lstrip().startswith("```"):
            in_code = not in_code
            continue
        if in_code:
            continue
        yield n + 1, line


def strip_noise(line: str) -> str:
    line = re.sub(r"\]\([^)]*\)", "]", line)       # 링크 주소
    line = re.sub(r"https?://\S+", "", line)
    return line


def check(text: str, full_text: str = ""):
    found = []
    investigation = "Incident Report" in (full_text or text)
    rules = RULES + INVESTIGATION_RULES if investigation else RULES
    if investigation:
        for n, raw in enumerate(text.split("\n"), 1):
            m = NEWS.search(raw)
            if m:
                found.append((n, "조사 글 출처", m.group(0), "뉴스·블로그 말고 한국어 공식 공지나 원 분석자 GitHub"))
    for no, raw in body_lines(text):
        if raw.lstrip().startswith("#") and HEADING_GEOT.search(raw):
            found.append((no, "'~것' 제목", raw.strip(), "명사로: '확인한 것' → '점검 결과', '아직 모르는 것' → '미확인 사항'"))
        if raw.lstrip().startswith(("#", "![", ">")):
            # 제목·이미지·인용(원문 인용)은 건너뜀
            continue
        line = strip_noise(raw)
        for m in PAREN.finditer(line):
            if not PAREN_OK.match(m.group(2)):
                found.append((no, "괄호 뜻풀이", m.group(0), "괄호를 빼고 문장 안에서 풀거나 용어 표로"))
        plain = re.sub(r"`[^`]*`", "", line)
        for name, rx, fix in rules:
            m = rx.search(plain.rstrip())
            if m and m.group(0).startswith("것이다") and is_guess(plain, m.start()):
                continue  # "비가 올 것이다" 같은 추측은 괜찮다
            if m:
                found.append((no, name, m.group(0).strip(), fix))
    return found


def main():
    try:
        data = json.load(sys.stdin)
    except Exception:
        return 0
    ti = data.get("tool_input") or {}
    path = ti.get("file_path") or ""
    if not re.search(r"src/content/blog/[^/]+\.md$", path):
        return 0
    text = ti.get("content") if data.get("tool_name") == "Write" else ti.get("new_string")
    if not text:
        return 0
    full = ""
    try:
        full = open(path, encoding="utf-8").read()
    except Exception:
        pass
    found = check(text, full)
    if not found:
        return 0
    out = [f"[슬롭 검사] {path} 에 새로 쓴 부분에서 {len(found)}건 걸렸다. 스킬(blog-writing) 5절 슬롭 표(조사, 장애 글은 references 슬롭 표도)대로 고쳐라. 글쓴이가 원래 쓴 문장이나 실제로 말한 표현이면 그대로 둔다."]
    for no, name, hit, fix in found[:40]:
        out.append(f"  - ({name}) 새 텍스트 {no}번째 줄: '{hit}' → {fix}")
    if len(found) > 40:
        out.append(f"  ... 외 {len(found) - 40}건")
    print("\n".join(out), file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main())
