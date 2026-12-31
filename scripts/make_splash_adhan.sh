#!/usr/bin/env bash
# توليد مقطع أذان شاشة البداية من التسجيل التركي الكامل بصوت أنور دومان.
# المصدر: مجموعة Kiwifu/adhan-mp3 على GitHub (مخصصة للتطبيقات الإسلامية والاستخدام الشخصي)
#   https://github.com/Kiwifu/adhan-mp3 — الملف: Anuar_Duman_-_Turkey_(أنوار_دومان_-_تركيا).mp3
# الاستخدام: ضع الملف الأصلي في /tmp/anuar-duman-turkey.mp3 ثم شغّل هذا السكربت.
set -euo pipefail
SRC="${1:-/tmp/anuar-duman-turkey.mp3}"
OUT="src/assets/adhan-splash.mp3"
FFMPEG="${FFMPEG:-ffmpeg}"
mkdir -p "$(dirname "$OUT")"
# من أول «الله أكبر» (0.5ث) لمدة 6.8ث، مع تلاشٍ في البداية والنهاية، أحادي 96kbps
"$FFMPEG" -y -ss 0.5 -i "$SRC" -t 6.8 -vn \
  -af "afade=t=in:st=0:d=0.25,afade=t=out:st=5.6:d=1.2" \
  -ac 1 -ar 44100 -codec:a libmp3lame -b:a 96k "$OUT"
echo "تم: $OUT"
