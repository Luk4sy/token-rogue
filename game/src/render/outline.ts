import { defaultFilterVert, Filter, GlProgram } from "pixi.js";

type Rgb = readonly [number, number, number];
const rgb = (c: Rgb) => c.map((v) => v.toFixed(3)).join(",");

// 合成角色轮廓后再描边，关节交叠处不会出现白缝。near 是贴身一圈，far 是外面一圈，间距为逻辑像素。
export function outline({ far = [0.94, 0.98, 1] as Rgb, near = [0.035, 0.065, 0.18] as Rgb, nearAt = 0.82, farAt = 1.72 } = {}) {
  return new Filter({
    resources: {
      flashUniforms: {
        uFlash: { value: 0, type: "f32" },
        /** 整只一起变淡，零件交叠处不会透出来。 */
        uFade: { value: 1, type: "f32" },
        /** 0 到 1，化成水泡消失。 */
        uMelt: { value: 0, type: "f32" },
      },
    },
    resolution: "inherit",
    antialias: "on",
    padding: 4,
    glProgram: GlProgram.from({
      vertex: defaultFilterVert,
      fragment: `
      in vec2 vTextureCoord;
      out vec4 finalColor;
      uniform sampler2D uTexture;
      uniform highp vec4 uInputSize;
      uniform vec4 uInputClamp;
      uniform vec4 uInputPixel;
      uniform float uFlash;
      uniform float uFade;
      uniform float uMelt;
      float edge(vec2 v) {
        return texture(uTexture,clamp(vTextureCoord+v*uInputSize.zw,uInputClamp.xy,uInputClamp.zw)).a;
      }
      void main(){
        vec4 c=texture(uTexture,vTextureCoord);
        vec2 px=uInputPixel.zw;
        vec3 around=texture(uTexture,vTextureCoord+vec2(px.x,0.)).rgb+texture(uTexture,vTextureCoord-vec2(px.x,0.)).rgb+texture(uTexture,vTextureCoord+vec2(0.,px.y)).rgb+texture(uTexture,vTextureCoord-vec2(0.,px.y)).rgb;
        c.rgb=clamp(c.rgb+mix(1.38,0.87,step(1.5,uInputPixel.x*uInputSize.z))*(c.rgb-around*.25)*smoothstep(.85,1.,c.a),vec3(0.),vec3(c.a));
        // 只换颜色不动透明度，外圈深色描边保持原样。
        c.rgb=mix(c.rgb,vec3(c.a),uFlash);
        float outer=0.,inner=0.;
        for(int i=0;i<8;i++){
          float a=float(i)*0.785398;
          vec2 v=vec2(cos(a),sin(a));
          inner=max(inner,edge(v*${nearAt.toFixed(2)}));
          outer=max(outer,edge(v*${farAt.toFixed(2)}));
        }
        vec4 rim=mix(vec4(${rgb(far)},1.),vec4(${rgb(near)},1.),inner);
        finalColor=(c+rim*max(inner,outer)*(1.-c.a))*uFade;
        if(uMelt>0.){
          // 大小不一、位置错开的圆泡一个个把身体吃掉，连邻格的泡一起算，剩下的边都是弧线。
          vec2 at=vTextureCoord*uInputSize.xy/11.;
          for(int i=0;i<3;i++)for(int j=0;j<3;j++){
            vec2 cell=floor(at)+vec2(float(i)-1.,float(j)-1.);
            float n=fract(sin(dot(cell,vec2(12.99,78.23)))*43758.5),m=fract(n*57.3);
            float r=clamp(uMelt*1.6-.6*n,0.,1.);
            finalColor*=smoothstep(r-.12,r,length(at-cell-.25-.5*vec2(n,m))+step(r,.001));
          }
        }
      }`,
    }),
  });
}
