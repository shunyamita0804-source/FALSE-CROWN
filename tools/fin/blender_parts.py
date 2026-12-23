import bpy, math, sys, os
from mathutils import Vector
OUT='/tmp/art/out/'
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s=bpy.context.scene; s.render.engine='CYCLES'; s.cycles.device='CPU'; s.cycles.samples=96; s.cycles.use_denoising=True
    s.render.film_transparent=True; s.view_settings.view_transform='Filmic'; s.view_settings.look='High Contrast'; s.view_settings.exposure=.35
    s.render.image_settings.color_mode='RGBA'; s.render.image_settings.file_format='PNG'
    w=bpy.data.worlds.new('w'); s.world=w; w.use_nodes=True
    w.node_tree.nodes['Background'].inputs[0].default_value=(.32,.36,.46,1); w.node_tree.nodes['Background'].inputs[1].default_value=.45
    return s
def mat(name,col,metal=0,rough=.4,noise=None,emit=None,alpha=1,coat=0):
    m=bpy.data.materials.new(name); m.use_nodes=True; n=m.node_tree; b=n.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value=(*col,1); b.inputs['Metallic'].default_value=metal; b.inputs['Roughness'].default_value=rough; b.inputs['Alpha'].default_value=alpha; b.inputs['Coat Weight'].default_value=coat
    if noise:
        t=n.nodes.new('ShaderNodeTexNoise'); t.inputs['Scale'].default_value=noise[0]; t.inputs['Detail'].default_value=8; t.inputs['Distortion'].default_value=noise[2]
        r=n.nodes.new('ShaderNodeValToRGB'); r.color_ramp.elements[0].position=.47; r.color_ramp.elements[1].position=.56; r.color_ramp.elements[0].color=(*noise[1],1); r.color_ramp.elements[1].color=(*col,1)
        n.links.new(t.outputs['Fac'],r.inputs['Fac']); n.links.new(r.outputs['Color'],b.inputs['Base Color'])
    if emit: b.inputs['Emission Color'].default_value=(*emit[0],1); b.inputs['Emission Strength'].default_value=emit[1]
    return m
def box(c,d,m,bev=.02,seg=3):
    bpy.ops.mesh.primitive_cube_add(size=1,location=c); o=bpy.context.object; o.scale=d; bpy.ops.object.transform_apply(scale=True)
    if bev: x=o.modifiers.new('b','BEVEL'); x.width=bev; x.segments=seg; o.data.polygons.foreach_set('use_smooth',[True]*len(o.data.polygons)); 
    o.data.materials.append(m); return o
def sun(rot,e,ang=.3,col=(1,.95,.86)):
    l=bpy.data.lights.new('s','SUN'); l.energy=e; l.angle=ang; l.color=col; o=bpy.data.objects.new('s',l); o.rotation_euler=rot; bpy.context.collection.objects.link(o)
def area(loc,e,size,col=(1,1,1)):
    l=bpy.data.lights.new('a','AREA'); l.energy=e; l.size=size; l.color=col; o=bpy.data.objects.new('a',l); o.location=loc; o.rotation_euler=(Vector((0,0,0))-Vector(loc)).to_track_quat('-Z','Y').to_euler(); bpy.context.collection.objects.link(o)
def cam(target,direction,scale,w,h):
    c=bpy.data.cameras.new('c'); c.type='ORTHO'; c.ortho_scale=scale; o=bpy.data.objects.new('c',c); d=Vector(direction).normalized(); o.location=Vector(target)+d*30; o.rotation_euler=d.to_track_quat('Z','Y').to_euler(); bpy.context.collection.objects.link(o)
    s=bpy.context.scene; s.camera=o; s.render.resolution_x=w; s.render.resolution_y=h
def go(name): bpy.context.scene.render.filepath=OUT+name; bpy.ops.render.render(write_still=True)
K=122.474
def isolight():
    def dsun(v,e,col,ang=.12):
        l=bpy.data.lights.new('s','SUN'); l.energy=e; l.angle=ang; l.color=col; o=bpy.data.objects.new('s',l); o.rotation_euler=Vector(v).to_track_quat('Z','Y').to_euler(); bpy.context.collection.objects.link(o)
    dsun((.62,.1,.9),3.6,(1,.93,.8)); dsun((.1,1,.35),.5,(.75,.82,1))
    # 金に映りこむ明るい板
    for p,e,z in(((9,-3,9),900,5),((-4,9,10),500,5),((9,9,3),260,4)): area(p,e,z,(1,.92,.8))
GOLD=dict(col=(1.0,.66,.2),metal=1,rough=.28)
def cube(tone,name):
    s=reset(); isolight(); g=mat('g',**GOLD); iv=mat('i',tone,rough=.32,noise=(1.7,tuple(x*.86 for x in tone),.8),coat=.4)
    e=.47
    box((0,0,0),(.96,.96,.96),iv,.03)
    t=.085
    for a in(-1,1):
        for b in(-1,1):
            p=.5-t/2
            box((a*p,b*p,0),(t,t,1),g,.02); box((a*p,0,b*p),(t,1,t),g,.02); box((0,a*p,b*p),(1,t,t),g,.02)
            for c in(-1,1): box((a*(p+.004),b*(p+.004),c*(p+.004)),(t*1.35,)*3,g,.02)
    # 面の飾り（ひし形）
    for ax in range(3):
        bpy.ops.mesh.primitive_cylinder_add(vertices=4,radius=.15,depth=.03,location=[.485 if i==ax else 0 for i in range(3)]); o=bpy.context.object
        o.rotation_mode='XYZ'; o.data.transform(__import__('mathutils').Matrix.Rotation(math.pi/4,4,'Z')); o.rotation_euler=[(0,math.pi/2,0),(math.pi/2,0,0),(0,0,0)][ax]; o.data.materials.append(g)
    cam((0,0,0),(1,1,1),256/K,256,256); go(name)
def frame(W,D,H,nm):
    # 絵の x は blender の y、y は blender の x
    for part in('back','front'):
        s=reset(); isolight(); g=mat('g',**GOLD); dk=mat('d',(.012,.02,.05),rough=.25,noise=(1.4,(.05,.06,.1),1.5),coat=.5); gl=mat('l',(.05,.09,.2),rough=.15,alpha=.55,coat=.6)
        X,Y,Z=D,W,H; t=.05; T=.1
        if part=='back':
            box((X/2,Y/2,-.16),(X+.36,Y+.36,.3),dk,.04); box((X/2,Y/2,-.3),(X+.5,Y+.5,.12),g,.04)
            box((-.03,Y/2,Z/2),(.04,Y,Z),gl,0); box((X/2,-.03,Z/2),(X,.04,Z),gl,0)
            for i in range(1,Y): box((0,i,Z/2),(.022,.022,Z),g,0); box((X/2,i,0),(X,.022,.022),g,0)
            for i in range(1,X): box((i,0,Z/2),(.022,.022,Z),g,0); box((i,Y/2,0),(.022,Y,.022),g,0)
            for k in range(1,Z): box((0,Y/2,k),(.022,Y,.022),g,0); box((X/2,0,k),(X,.022,.022),g,0)
            for p,d in(((0,0,Z/2),(T,T,Z+T)),((0,Y/2,Z),(T,Y,T)),((X/2,0,Z),(X,T,T)),((X,0,Z/2),(T,T,Z+T)),((0,Y,Z/2),(T,T,Z+T))): box(p,d,g,.03)
        else:
            for p,d in(((X,Y,Z/2),(t,t,Z)),((X,Y/2,Z),(t,Y,t)),((X/2,Y,Z),(X,t,t))): box(p,d,g,.015)
            for p in((X,Y,Z),(X,0,Z),(0,Y,Z)):
                bpy.ops.mesh.primitive_uv_sphere_add(radius=.09,location=p); o=bpy.context.object; o.data.materials.append(g); bpy.ops.object.shade_smooth()
        k=80/.8165; w=int((X+Y)*.7072*k+90); h=int(((X+Y)*.4083+Z*.8165)*k+110); m=max(w,h)
        cam((X/2,Y/2,Z/2),(1,1,1),m/k,w,h); go(f'{nm}_{part}')
def gear(n,style,name):
    s=reset(); s.cycles.samples=96
    M=9.2; R=n*4.6; u=.1   # 1px=.1
    g=mat('g',**GOLD); st=mat('s',(.42,.44,.5),metal=1,rough=.3); nav=mat('n',(.015,.03,.1),rough=.3,coat=.6); red=mat('r',(.35,.01,.02),rough=.25,coat=.8); br=mat('b',(.5,.25,.07),metal=1,rough=.34)
    body={'gold':g,'steel':st,'bronze':br}[style]
    import bmesh
    me=bpy.data.meshes.new('t'); bm=bmesh.new(); pts=[]
    ro,ri=R+M*.82,R-M*.95
    for i in range(n):
        a=2*math.pi*i/n; q=2*math.pi/n
        for f,r in((-.32,ri),(-.27,ri+1),(-.135,ro-1),(-.1,ro),(.1,ro),(.135,ro-1),(.27,ri+1),(.32,ri)): pts.append((math.cos(a+f*q)*r*u,math.sin(a+f*q)*r*u))
    vs=[bm.verts.new((x,y,0)) for x,y in pts]; f=bm.faces.new(vs); r=bmesh.ops.extrude_face_region(bm,geom=[f]); bmesh.ops.translate(bm,verts=[v for v in r['geom'] if isinstance(v,bmesh.types.BMVert)],vec=(0,0,1.3)); bmesh.ops.recalc_face_normals(bm,faces=bm.faces)
    bm.to_mesh(me); o=bpy.data.objects.new('t',me); bpy.context.collection.objects.link(o); me.materials.append(body); b=o.modifiers.new('b','BEVEL'); b.width=.14; b.segments=2; b.limit_method='ANGLE'
    def cyl(r,z,d,m,v=64):
        bpy.ops.mesh.primitive_cylinder_add(vertices=v,radius=r*u,depth=d,location=(0,0,z)); q=bpy.context.object; q.data.materials.append(m); bv=q.modifiers.new('b','BEVEL'); bv.width=.1; bv.segments=3; bv.limit_method='ANGLE'; bpy.ops.object.shade_auto_smooth() if hasattr(bpy.ops.object,'shade_auto_smooth') else None; return q
    def ring(r,t,z,m): bpy.ops.mesh.primitive_torus_add(major_radius=r*u,minor_radius=t*u,location=(0,0,z),major_segments=96,minor_segments=14); bpy.context.object.data.materials.append(m); bpy.ops.object.shade_smooth()
    inner=R-M*2
    cyl(inner,1.28,.3,nav); ring(inner,2.2,1.4,g)
    k=6 if n>=13 else 5 if n>=10 else 4
    for i in range(k):
        a=2*math.pi*i/k; L=inner-1; bpy.ops.mesh.primitive_cube_add(size=1,location=(math.cos(a)*L*u/2,math.sin(a)*L*u/2,1.5)); q=bpy.context.object; q.scale=(L*u,max(.45,inner*.13*u),.35); q.rotation_euler=(0,0,a); bpy.ops.object.transform_apply(scale=True); q.data.materials.append(body); bv=q.modifiers.new('b','BEVEL'); bv.width=.1; bv.segments=2
    cyl(inner*.36,1.75,.6,body); ring(inner*.36,1.6,2.05,g); cyl(inner*.2,2.1,.4,red if n==18 else g)
    for i in range(8):
        a=i*math.pi/4+.3; l=bpy.data.lights.new('a','AREA'); l.energy=[420,300,220,220,240,220,220,300][i]*(n/12)**2; l.size=9; q=bpy.data.objects.new('a',l); q.location=(math.cos(a)*n*1.1,math.sin(a)*n*1.1,n*1.15); q.rotation_euler=(-q.location).to_track_quat('-Z','Y').to_euler(); bpy.context.collection.objects.link(q)
    px=int((ro+4)*2*2); cam((0,0,0),(0,0,1),px/2*u,px,px); go(name)
def crank():
    s=reset(); g=mat('g',**GOLD); red=mat('r',(.45,.012,.025),rough=.22,coat=.9)
    box((0,3.2,0),(1.5,8.2,.8),g,.3); 
    for y,r,z,m in((0,1.5,.3,g),(6.8,1.35,.3,g),(6.8,1.75,1.6,red)):
        bpy.ops.mesh.primitive_cylinder_add(vertices=64,radius=r,depth=1.6,location=(0,y,z)); q=bpy.context.object; q.data.materials.append(m); bv=q.modifiers.new('b','BEVEL'); bv.width=.45; bv.segments=5; bv.limit_method='ANGLE'; bpy.ops.object.shade_auto_smooth()
    area((-8,14,16),1500,8,(1,.95,.85)); area((10,-4,14),600,8)
    cam((0,3.2,0),(0,0,1),13,140,260); go('crank')
what=sys.argv[1]
if what=='cubes':
    cube((.80,.74,.62),'cube_a'); cube((.72,.62,.47),'cube_b'); cube((.62,.66,.74),'cube_c'); crank()
if what=='frames':
    for i,b in enumerate([(3,3,3),(4,3,3),(4,4,3),(4,4,4)]): frame(*b,f'box{i}')
if what=='gears':
    for n in(8,9,11,12,13,14,16,18): gear(n,'gold' if n in(18,12) else ('steel' if n in(8,11,14) else 'bronze'),f'gear{n}')
