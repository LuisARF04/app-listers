"""Prepara Android para los avisos nativos de Stash (WorkManager de Android, sin motores de terceros):
la librería androidx.work en build.gradle y el permiso para mostrar notificaciones."""
import sys

gradle_path, manifest_path = sys.argv[1], sys.argv[2]
DEP = 'implementation "androidx.work:work-runtime:2.9.1"'

g = open(gradle_path, encoding='utf-8').read()
if 'androidx.work:work-runtime' not in g:
    i = g.find('dependencies {')
    if i < 0:
        sys.exit('No encontré el bloque dependencies en build.gradle')
    i += len('dependencies {')
    g = g[:i] + '\n    ' + DEP + g[i:]
    open(gradle_path, 'w', encoding='utf-8').write(g)

m = open(manifest_path, encoding='utf-8').read()
if 'POST_NOTIFICATIONS' not in m:
    m = m.replace('</manifest>', '    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />\n</manifest>', 1)
# Widget de la pantalla del teléfono (próximos estrenos de «Siguiendo»)
widget = '''        <receiver
            android:name="com.applisters.catalogo.StashWidget"
            android:exported="false"
            android:label="Stash · próximos estrenos">
            <intent-filter>
                <action android:name="android.appwidget.action.APPWIDGET_UPDATE" />
            </intent-filter>
            <meta-data
                android:name="android.appwidget.provider"
                android:resource="@xml/stash_widget_info" />
        </receiver>
'''
if 'StashWidget' not in m:
    if '</application>' not in m:
        sys.exit('No encontré </application> en el manifiesto')
    m = m.replace('</application>', widget + '    </application>', 1)
open(manifest_path, 'w', encoding='utf-8').write(m)
print('Android listo para los avisos nativos')
