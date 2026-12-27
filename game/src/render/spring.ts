/** 阻尼弹簧，用闭式解推进：同样的时长不论拆成几帧，结果都一样，60Hz 与 180Hz 手感一致。 */
export class Spring {
  speed = 0;
  /** zeta 小于 1，越小回摆越多。 */
  constructor(
    private omega: number,
    private zeta: number,
    public value = 0,
  ) {}

  /** 瞬间给一个速度，使静止弹簧的峰值约为 peak。 */
  kick(peak: number) {
    const r = Math.sqrt(1 - this.zeta ** 2);
    const reach = Math.exp((-this.zeta / r) * Math.acos(this.zeta));
    this.speed += (peak * this.omega) / reach;
  }

  follow(target: number, ms: number) {
    const t = ms / 1000,
      decay = this.zeta * this.omega,
      wave = this.omega * Math.sqrt(1 - this.zeta ** 2);
    const x = this.value - target,
      b = (this.speed + decay * x) / wave;
    const e = Math.exp(-decay * t),
      c = Math.cos(wave * t),
      s = Math.sin(wave * t);
    this.value = target + e * (x * c + b * s);
    this.speed = e * ((b * wave - decay * x) * c - (x * wave + decay * b) * s);
  }
}
