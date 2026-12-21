"""Run in Blender with factory defaults. The Blender project uses only this scan."""

import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

base = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
shots = json.loads((base / "shots.json").read_text())
length = len(shots[0])


def check(s):
    print(
        "CHECK",
        [(o.name, len(o.data.points)) for o in s.objects if o.type == "POINTCLOUD"],
        s.camera.name,
        len(s.timeline_markers),
        flush=True,
    )
    assert len([o for o in s.objects if o.type == "CAMERA"]) == 8
    cloud = next(o.data for o in s.objects if o.type == "POINTCLOUD")
    assert {"rotation", "scale", "radiance:base", "radiance:sh_7"} <= {
        a.name for a in cloud.attributes
    }
    assert s.frame_end == length * 8
    assert all(m.camera for m in s.timeline_markers)
    assert len(s.timeline_markers) == 8
    assert (
        sum(len(o.data.points) for o in s.objects if o.type == "POINTCLOUD")
        == json.load(open(base / "quality.json"))["count"]
    )


if "verify" in sys.argv:
    s = bpy.context.scene
    check(s)
else:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.name = "Reconstruction"
    s.render.engine = "CYCLES"
    s.cycles.samples = 30
    s.cycles.use_denoising = True
    s.cycles.device = "CPU"
    s.world = bpy.data.worlds.new("Dim backdrop")
    s.world.color = (0.008, 0.011, 0.017)
    s.render.resolution_percentage = 100
    s.render.resolution_x = 1920
    s.render.resolution_y = 1080
    s.render.image_settings.file_format = "PNG"
    s.render.filepath = "//frames/Frame-"
    s.view_settings.view_transform = "Standard"
    s.view_settings.look = "None"
    s.frame_start = 1
    s.frame_end = 8 * length
    s.render.fps = 24
    bpy.ops.wm.ply_import(filepath=str(base / "Scene.ply"))
    cloud = bpy.context.object
    cloud.name = "Reconstruction | Gaussian reconstruction"
    print(
        "CLOUD",
        cloud.type,
        len(cloud.data.points),
        [m.name for m in cloud.data.materials],
    )
    cloud["Camera scale"] = "Relative scene units"
    camgroup = bpy.data.collections.new("Eight moving cameras")
    s.collection.children.link(camgroup)
    for i, shot in enumerate(shots):
        key = str(i + 1).zfill(2) + " | " + shot[0]["name"]
        cd = bpy.data.cameras.new(key)
        cd.sensor_fit = "VERTICAL"
        cd.sensor_height = 24
        cd.clip_start = 0.047
        cd.clip_end = 24
        v = bpy.data.objects.new(key, cd)
        camgroup.objects.link(v)
        v.rotation_mode = "QUATERNION"
        for j, t in enumerate(shot):
            frame = i * length + 1 + j
            v.location = t["eye"]
            v.rotation_quaternion = Vector(t["dir"]).to_track_quat("-Z", "Y")
            cd.lens = 12 / math.tan(math.radians(t["fov"] * 0.5))
            v.keyframe_insert(data_path="location", frame=frame)
            v.keyframe_insert(data_path="rotation_quaternion", frame=frame)
            cd.keyframe_insert(data_path="lens", frame=frame)
        marker = s.timeline_markers.new(key, frame=i * length + 1)
        marker.camera = v
        if i == 0:
            s.camera = v
    s.frame_set(max(1, length // 2))
    bpy.context.view_layer.update()
    check(s)
    bpy.ops.object.select_all(action="DESELECT")
    for a in bpy.context.screen.areas:
        if a.type == "VIEW_3D":
            a.spaces.active.region_3d.view_perspective = "CAMERA"
            a.spaces.active.region_3d.view_camera_zoom = 3
            a.spaces.active.overlay.show_overlays = False
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(
        filepath=str(base / "Scene.blend"), compress=True, copy=True
    )
