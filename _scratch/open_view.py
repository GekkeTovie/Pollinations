import bpy

# the render-only floor and the parked fit ring are not part of the lamp
for name in ("Floor", "E27FitRing"):
    ob = bpy.data.objects.get(name)
    if ob:
        ob.hide_viewport = True

for ob in bpy.data.objects:
    ob.select_set(False)
for name in ("LighterBody", "E27Head", "E27Lever", "BulbCap", "BulbNeck", "BulbGlass"):
    ob = bpy.data.objects.get(name)
    if ob:
        ob.hide_viewport = False
        ob.select_set(True)

for area in bpy.context.screen.areas:
    if area.type != 'VIEW_3D':
        continue
    try:
        area.spaces.active.shading.type = 'MATERIAL'
    except Exception as exc:
        print("shading:", exc)
    region = next((r for r in area.regions if r.type == 'WINDOW'), None)
    if region is None:
        continue
    try:
        with bpy.context.temp_override(window=bpy.context.window, area=area, region=region):
            bpy.ops.view3d.view_axis(type='FRONT')
            bpy.ops.view3d.view_selected()
        print("VIEW READY")
    except Exception as exc:
        print("view failed:", exc)
