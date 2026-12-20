import fs from 'node:fs/promises';
import path from 'node:path';
import { randomBytes, pbkdf2Sync, createCipheriv, createDecipheriv, createHash } from 'node:crypto';

const portalRoot =
  '/Users/kimkirik/Documents/Codex/2026-10-10/pwd-https-kirik-apps-pages-dev/restored-kirik-apps-portal-source';
const projectRoot = '/Volumes/lucahdd/Antigravity/cny-smart-calc';
const apkPath = '/Volumes/lucahdd/Antigravity/위안화_똑똑환율계산기_v1.0.0.apk';
const password = Buffer.from('!kirik1004!', 'utf8');

// 1. 기존 apps.json 백업
const appsPath = path.join(portalRoot, 'apps.json');
const hostLinksPath = path.join(portalRoot, 'host-links.json');
const rawAppsJson = await fs.readFile(appsPath, 'utf8');
const rawHostLinksJson = await fs.readFile(hostLinksPath, 'utf8');
await fs.writeFile(path.join(projectRoot, 'apps.json.backup_before_cny_smart_calc'), rawAppsJson);

// 2. 썸네일 복사 -> public/thumbs/cny-smart-calc.jpg
const thumbSrc = path.join(projectRoot, 'public', 'thumb.jpg');
await fs.copyFile(thumbSrc, path.join(portalRoot, 'public', 'thumbs', 'cny-smart-calc.jpg'));
try {
  await fs.copyFile(thumbSrc, path.join(portalRoot, 'thumbs', 'cny-smart-calc.jpg'));
} catch {
  // ignore
}
console.log('Copied thumbnail cny-smart-calc.jpg');

// 3. APK 암호화 패키징 (기존 포털 규격 AES-GCM + PBKDF2-SHA256 600,000회)
const salt = randomBytes(32);
const keyVersion = randomBytes(6).toString('hex');
const key = pbkdf2Sync(password, salt, 600000, 32, 'sha256');
password.fill(0);

const sha = (data) => createHash('sha256').update(data).digest('hex');

function seal(bytes, aad) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(aad));
  const encrypted = Buffer.concat([cipher.update(bytes), cipher.final(), cipher.getAuthTag()]);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(Buffer.from(aad));
  decipher.setAuthTag(encrypted.subarray(-16));
  const restored = Buffer.concat([decipher.update(encrypted.subarray(0, -16)), decipher.final()]);
  if (!restored.equals(bytes)) throw new Error('Encrypted APK verification failed');
  return { iv: iv.toString('base64'), encrypted };
}

const apkBytes = await fs.readFile(apkPath);
const digest = sha(apkBytes);
const appId = 'cny-smart-calc';
const id = `${appId}-0-${digest.slice(0, 12)}-${keyVersion}`;
const folder = `protected-apks/${id}`;
await fs.mkdir(path.join(portalRoot, 'public', folder), { recursive: true });

const probe = seal(Buffer.from('Kirik APK download v1'), `${id}:check`);
const chunkSize = 8 * 1024 * 1024;
const parts = [];

for (let start = 0, partIndex = 0; start < apkBytes.length; start += chunkSize, partIndex++) {
  const part = apkBytes.subarray(start, Math.min(start + chunkSize, apkBytes.length));
  const sealed = seal(part, `${id}:${partIndex}`);
  const relative = `${folder}/part-${partIndex}.bin`;
  await fs.writeFile(path.join(portalRoot, 'public', relative), sealed.encrypted);
  parts.push({ url: `/${relative}`, iv: sealed.iv, size_bytes: part.length, sha256: sha(part) });
}

const encryptedDownload = {
  id,
  version: 1,
  algorithm: 'AES-GCM',
  kdf: 'PBKDF2-SHA256',
  iterations: 600000,
  salt: salt.toString('base64'),
  check: {
    iv: probe.iv,
    ciphertext: probe.encrypted.toString('base64'),
  },
  filename: 'cny-smart-calc-1.0.0.apk',
  label: 'Android APK 다운로드',
  platform: 'Android 8.0 이상',
  app_version: '1.0.0',
  size_bytes: apkBytes.length,
  sha256: digest,
  parts,
};

console.log('Encrypted APK created:', encryptedDownload.id);

// 4. apps.json에 cny-smart-calc 카드만 추가/업데이트 (다른 카드/레이아웃 변경 없음)
const apps = JSON.parse(rawAppsJson);
const existingIdx = apps.findIndex((a) => a.id === appId);

const newApp = {
  id: appId,
  title: '위안화 똑똑 환율계산기',
  category: 'life',
  description:
    '💴 중국 여행 필수 한 손 똑똑 환율 계산기! 원화(KRW)·위안화(CNY)·달러(USD) 실시간 동시 환산, 30분 오프라인 캐시, 통화별 빠른 금액(+1만원/+10元/+10$) & 사칙연산 키패드, 200위안 초과 수수료 3% 절약 알림, ☰ 메뉴 내 흥정 크게 보기·N빵·지출 기록장·수동 환율 지원!',
  url: 'https://cny-smart-calc.pages.dev/',
  status_label: '💴 모바일 웹 · 오프라인 · Android APK',
  emoji: '💴',
  installable: true,
  downloads: [],
  encrypted_downloads: [encryptedDownload],
  download_note: '웹으로 바로 계산 · Android APK 다운로드는 비밀번호가 필요해요.',
  tags: [
    '위안화',
    '환율계산기',
    '중국여행',
    '원화',
    '달러',
    '알리페이',
    '위챗페이',
    '똑똑계산기',
    '흥정',
    'N빵',
  ],
  thumbnail: 'thumbs/cny-smart-calc.jpg',
};

if (existingIdx >= 0) {
  apps[existingIdx] = newApp;
  console.log('Updated existing cny-smart-calc card.');
} else {
  apps.unshift(newApp);
  console.log('Added new cny-smart-calc card to apps catalog.');
}

await fs.writeFile(appsPath, JSON.stringify(apps, null, 2) + '\n');

// 5. host-links.json 업데이트
const hostLinks = JSON.parse(rawHostLinksJson);
hostLinks.apps = hostLinks.apps || {};
hostLinks.apps[appId] = {
  pc: { url: 'https://cny-smart-calc.pages.dev/' },
  mobile: { url: 'https://cny-smart-calc.pages.dev/' },
};
await fs.writeFile(hostLinksPath, JSON.stringify(hostLinks, null, 2) + '\n');
console.log('Updated apps.json & host-links.json cleanly. Total apps:', apps.length);
