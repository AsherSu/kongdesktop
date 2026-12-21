// Trusted, build-time shaders. No package-provided source is compiled.
cbuffer Frame : register(b0) {
    float2 pixels; float seconds; float burst;
    float angle; float tilt; float bloom; float scale;
};
struct Particle { float4 posSize; float4 tintKind; float4 escapePhase; };
StructuredBuffer<Particle> instances : register(t0);
struct Sprite { float4 pos:SV_Position; float2 uv:TEXCOORD0; float4 color:COLOR; };
Sprite TreeVS(uint id:SV_InstanceID, uint vertex:SV_VertexID) {
    Particle item=instances[id];
    float3 p=item.posSize.xyz;
    float phase=item.escapePhase.w, k=item.tintKind.w;
    float2 corner=float2(vertex&1,1-(vertex>>1))*2-1;
    float2 origin;
    float size=item.posSize.w;
    float intensity=1;
    if(k==6) {
        float2 uv=frac(p.xy+float2(.017*sin(seconds*.53+phase)+seconds*.006,seconds*(.024+.048*p.z)));
        origin=(uv*2-1)*float2(1,-1);
    } else {
        float intro=1-smoothstep(0,1.85,seconds-.105*phase-.05*p.y);
        float spread=max(intro*1.65,.72*smoothstep(0,.55,burst)*(1-smoothstep(.55,2.32,burst-.04*phase)));
        p+=item.escapePhase.xyz*spread;
        bool star=k==3 || k==5;
        p.xy+=(star?.004:k==2?.012:.037)*float2(sin(seconds*.83+2*phase),sin(seconds*1.37+phase));
        float a=(star?0:angle)+spread*.64;
        p.xz=p.xz*cos(a)+float2(-p.z,p.x)*sin(a);
        if(!star){
            float h=p.y+4;
            p.y=h*cos(tilt)-p.z*sin(tilt)-4-h*h*.0178*sin(tilt);
            p.z=h*sin(tilt)+p.z*cos(tilt);
        }
        float perspective=28/max(1.,28-p.z);
        origin=p.xy*perspective*scale/6*float2(pixels.y/pixels.x,1);
        float pulse=.86+.17*sin(seconds*1.8+phase)+.76*pow(saturate(sin(seconds*(2+phase*.45)+phase)),10);
        intensity=pulse*(1-.55*saturate(spread))*(star?1:lerp(k==4?.53:.135,1.31,smoothstep(-.85,.88,p.z/(.48+abs(4-p.y)*.24))));
        size*=perspective*(.92+.08*pulse);
    }
    float flare=(k==1 || k==5)?1:0;
    size*=pixels.y*scale/900;
    Sprite o;
    o.pos=float4(origin+corner*max(2,size*(1+2.4*flare))/pixels,0,1);
    o.uv=corner;
    o.color=float4(item.tintKind.rgb*intensity*saturate(size*size*.25),flare);
    return o;
}
float4 TreePS(Sprite i):SV_Target {
    float r=length(i.uv),d=r*(1+i.color.a*2.4);
    float glow=exp(-23*d*d)+.16*exp(-4.7*d*d);
    glow+=i.color.a*.56*exp(-min(abs(i.uv.x),abs(i.uv.y))*102)*pow(saturate(1-r),3);
    return float4(i.color.rgb*glow,0);
}
struct Screen {float4 pos:SV_Position;float2 uv:TEXCOORD0;};
Screen BloomVS(uint id:SV_VertexID){
    Screen o;o.uv=float2((id<<1)&2,id&2);o.pos=float4(o.uv*float2(2,-2)+float2(-1,1),0,1);return o;
}
Texture2D lights:register(t1);
SamplerState linearClamp:register(s0);
float3 sampleLight(float2 uv,float level){return lights.SampleLevel(linearClamp,uv,level).rgb;}
float4 BloomPS(Screen i):SV_Target {
    float2 uv=i.uv;
    float3 color=sampleLight(uv,0)+bloom*(.24*sampleLight(uv,1.5)+.32*sampleLight(uv,2.8)+.31*sampleLight(uv,4.1)+.29*sampleLight(uv,5.7));
    float floorY=(uv.y-.5)/scale-.334;
    if(floorY>0){
        float wave=sin(1504*uv.y+2*seconds+sin(uv.x*120))*cos(uv.y*723.5+.9*seconds);
        color+=sampleLight(float2(uv.x+wave*.016*scale,.5+(.318-floorY*2.65)*scale),2.4)*(.31+.23*wave)*exp(-floorY*13)*smoothstep(0,.022,floorY);
    }
    color=1-exp(-color*1.32);
    return float4(color,max(color.r,max(color.g,color.b)));
}
