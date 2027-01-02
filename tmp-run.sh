mkdir -p out
adb install -r -g android/app/build/outputs/apk/debug/app-debug.apk; adb install -r -g android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb shell am instrument -w es.peakphysique.app.test/androidx.test.runner.AndroidJUnitRunner | tee out/res.txt
for f in $(adb shell ls /data/local/tmp | tr -d '\r' | grep png); do adb pull /data/local/tmp/$f out/ >/dev/null; done
adb logcat -d | grep -E "PIPTEST|RestPip|Capacitor/Console|FATAL|AndroidRuntime" | tail -80 | tee out/log.txt
grep -q "OK (1 test)" out/res.txt
