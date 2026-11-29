import path from 'node:path';

/** 비공개 블록 원문 위치 (Actions가 비공개 저장소에서 받아 둠) */
export const SECRETS_DIR = path.resolve(process.env.NK_SECRETS_DIR || '.secrets-repo/_secrets');
/** scripts/secret-prepare.mjs 가 미리 계산한 비밀번호 키 */
export const PWKEYS_FILE = path.join(SECRETS_DIR, '.pwkeys.json');
/** 비공개 블록 안 PDF: 빌드 전에 암호화해서 여기에 둠 (사이트의 /_sf/…), 파일 키는 FILEKEYS_FILE */
export const SF_DIR = path.resolve('public/_sf');
export const FILEKEYS_FILE = path.join(SECRETS_DIR, '.filekeys.json');
/** 공개 예정일이 지난 블록의 PDF는 평문으로 여기에 (사이트의 /_sr/…) */
export const SR_DIR = path.resolve('public/_sr');
/** 블록 안의 비공개 PDF 주소 (/_secret/images/…/x.pdf) */
export const SECRET_PDF_RE = /\/_secret\/[^\s)"'<>]+?\.pdf/gi;
/** Argon2id 설정 (글 화면 src/lib/secret-client.ts 는 카드의 data-m / data-t 값을 씀) */
export const ARGON = { memorySize: 131072, iterations: 3, parallelism: 1 }; // 128 MiB
