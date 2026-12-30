# 数据字段（自动生成）

| ID | 属性 | 单位 | 权限 | 预览值 |
|---|---|---|---|---|
| 1 | kong.cpu.usage | % | system.cpu.read | 38 |
| 2 | kong.memory.usage | % | system.memory.read | 67 |
| 2 | kong.memory.usedBytes | bytes | system.memory.read | 8589934592 |
| 2 | kong.memory.totalBytes | bytes | system.memory.read | 17179869184 |
| 3 | kong.gpu.usage | % | system.gpu.read | 24 |
| 4 | kong.network.downloadBytesPerSecond | bytes/s | system.network.read | 131072 |
| 4 | kong.network.uploadBytesPerSecond | bytes/s | system.network.read | 8192 |
| 5 | kong.media.title | text | media.read | Sample track |
| 5 | kong.media.artist | text | media.read | Sample artist |
| 5 | kong.media.playing | boolean | media.read | false |
| 5 | kong.media.cover | handle | media.read | null |
| 6 | kong.weather.temperature | °C | weather.read | 21 |
| 6 | kong.weather.condition | text | weather.read | Clear |
| 6 | kong.weather.humidity | % | weather.read | 55 |
| 6 | kong.weather.cityName | text | weather.read | 上海 |
| 6 | kong.weather.source | text | weather.read | MET Norway |
| 6 | kong.weather.updatedAt | UTC ms | weather.read | 1797696000000 |
| 6 | kong.weather.isDay | boolean | weather.read | true |
| 6 | kong.weather.stale | boolean | weather.read | false |
| 7 | kong.calendar.date | YYYY-MM-DD | calendar.read | 2026-12-19 |
| 7 | kong.calendar.weekday | ISO 1-7 | calendar.read | 6 |
| 9 | kong.docker.snapshot | JSON | docker.read | null |
| 10 | kong.app.id | path | app.status.read | null |
| 10 | kong.app.name | name | app.status.read | null |
| 10 | kong.app.windowCount | windows | app.status.read | 2 |
| 10 | kong.app.foreground | boolean | app.status.read | true |
| 11 | kong.storage.volumes | JSON | system.storage.read | null |
