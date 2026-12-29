#!/bin/bash
# Tries the finished app on a Mac: links and pages arrive the way macOS sends them.
#   bash tests/mac.sh path/to/Nobite.app
# It writes Nobite's settings for the current user, so it is meant for a Mac that nobody uses.
set -eu
app=$1; work=$(mktemp -d); opened="$work/opened.txt"; touch "$opened"
settings="$HOME/Library/Application Support/Nobite"
[ -e "$settings" ] && { echo "Nobite was used here before. Not touching its settings."; exit 1; }

osacompile -o "$work/Stand In.app" -e "on open location address
do shell script \"echo \" & quoted form of address & \" >> $opened\"
end open location
on open files_
repeat with one in files_
do shell script \"echo \" & quoted form of (POSIX path of one) & \" >> $opened\"
end repeat
end open"
mkdir -p "$settings"
agreed=$(sed -n 's/^const DATA_PRACTICES = \([0-9]*\);.*/\1/p' "$(dirname "$0")/../desktop/lib/settings.js")
echo "{\"agreed\":$agreed,\"startup\":true,\"browser\":\"$work/Stand In.app\"}" > "$settings/settings.json"

cat > "$work/windows.swift" <<'SWIFT'
import CoreGraphics
let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] ?? []
let mine = list.filter { ($0["kCGWindowOwnerName"] as? String) == "Nobite" }.compactMap { $0["kCGWindowBounds"] as? [String: Double] }
print(mine.filter { ($0["Height"] ?? 0) > 200 }.map { "\(Int($0["Width"]!))x\(Int($0["Height"]!))" }.joined(separator: " "))
SWIFT
swiftc -o "$work/windows" "$work/windows.swift"
windows() { "$work/windows"; }
wait_for() { for _ in $(seq 60); do if eval "$2"; then echo "ok   $1"; return; fi; sleep 0.5; done; echo "FAIL $1"; echo "opened: $(cat "$opened")"; echo "windows: $(windows)"; failed=1; }
failed=0

open -a "$app" 'https://plain.example/a?b=1&c=2'
wait_for 'a clean link that starts Nobite goes on to the browser' "grep -qxF 'https://plain.example/a?b=1&c=2' '$opened'"
sleep 2; wait_for 'without a window' '[ -z "$(windows)" ]'
open -a "$app" 'https://paypa1.example/signin'
wait_for 'a risky link opens the warning' '[ -n "$(windows)" ]'
[ -n "${SHOTS:-}" ] && screencapture -x "$SHOTS/mac-warning.png" || true
wait_for 'and is not opened' "[ \$(wc -l < '$opened') -eq 1 ]"
before=$(windows)
open "$app"
wait_for 'opening the app shows its window' "[ \"\$(windows)\" != '$before' ]"
sleep 1; [ -n "${SHOTS:-}" ] && screencapture -x "$SHOTS/mac-home.png" || true
echo '<p>Hello' > "$work/page.html"
open -a "$app" "$work/page.html"
wait_for 'a clean web page file goes on to the browser' "grep -q 'page.html' '$opened'"
printf 'MZ dummy' > "$work/invoice.pdf"
before=$(windows)
open -a "$app" "$work/invoice.pdf"
wait_for 'a disguised file opens the warning' "[ \"\$(windows)\" != '$before' ]"
pkill -x Nobite || true
sleep 1; rm -rf "$settings" # made by this script, see above
exit $failed
