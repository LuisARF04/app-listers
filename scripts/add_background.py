"""Prepara Android para el Background Runner (avisos con la app cerrada):
la carpeta de librerías del plugin en build.gradle y los permisos de notificaciones."""
import sys

gradle_path, manifest_path = sys.argv[1], sys.argv[2]
LIBS = "'../../node_modules/@capacitor/background-runner/android/src/main/libs'"

g = open(gradle_path, encoding='utf-8').read()
if 'background-runner' not in g:
    old = "dirs '../capacitor-cordova-android-plugins/src/main/libs', 'libs'"
    if old in g:
        g = g.replace(old, f"dirs '../capacitor-cordova-android-plugins/src/main/libs', {LIBS}, 'libs'", 1)
    else:
        g += f"\nrepositories {{\n    flatDir {{\n        dirs {LIBS}, 'libs'\n    }}\n}}\n"
    open(gradle_path, 'w', encoding='utf-8').write(g)

m = open(manifest_path, encoding='utf-8').read()
for perm in ('POST_NOTIFICATIONS', 'SCHEDULE_EXACT_ALARM'):
    if perm not in m:
        m = m.replace('</manifest>', f'    <uses-permission android:name="android.permission.{perm}" />\n</manifest>', 1)
open(manifest_path, 'w', encoding='utf-8').write(m)
print('Android listo para los avisos en segundo plano')
