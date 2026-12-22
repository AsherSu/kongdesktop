cbuffer Frame : register(b0) {float4 frame;float4 pointerData;float4 params[64];float4 weights;};
Texture2D image : register(t1);
SamplerState linearClamp : register(s0);
float4 ScenePS(float4 pos:SV_Position,float2 uv:TEXCOORD0):SV_Target {
    float4 base=image.SampleLevel(linearClamp,uv,0);
    float3 c=base.rgb;
    c+=weights.x*image.SampleLevel(linearClamp,uv,1.4).rgb;
    c+=weights.y*image.SampleLevel(linearClamp,uv,2.6).rgb;
    c+=weights.z*image.SampleLevel(linearClamp,uv,4.0).rgb;
    c+=weights.w*image.SampleLevel(linearClamp,uv,5.6).rgb;
    c=frame.w>0?1-exp(-c*frame.w):saturate(c);
    return float4(c,saturate(max(base.a,max(c.r,max(c.g,c.b)))));
}
