// 适配器逻辑的离线自检：node extension/selftest.js
const { findObjectsByKeyValue, extractPrompt, findVideoUrl, findDuration, findAspectRatio, numberToRatio, idFromDetailHref } = require('./adapters.js');
const assert = require('node:assert');

// 链接 → 作品 ID：兼容旧 /detail/ 与新 /ai-tool/work-detail/，排除 activity-detail
assert.equal(idFromDetailHref('/detail/abc123456'), 'abc123456');
assert.equal(idFromDetailHref('/ai-tool/work-detail/7678545402018237705?workDetailType=Image&itemType=9'), '7678545402018237705');
assert.equal(idFromDetailHref('/ai-tool/work-detail/7699409673690320152?workDetailType=ShowcaseVideo&itemType=210'), '7699409673690320152');
assert.equal(idFromDetailHref('/ai-tool/activity-detail/2026-806-dreamina-weekly-challenge'), null);

const apiResponse = {
  data: {
    work_list: [
      {
        draft_id: 'A1',
        draft_content: JSON.stringify({ prompt: '一只戴眼镜的橘猫，水彩风格', negative_prompt: '模糊' }),
        model_name: '图片 3.0',
        user: { nickname: '小明' },
      },
      { item_id: 'A2', prompt: '赛博朋克城市夜景' },
      { id: 'A3', description: '没有 prompt 字段时退到 description' },
      {
        draft_id: 'V1',
        prompt: '海边日落延时',
        model_name: '视频 V8.2',
        ratio: '16:9',
        duration: 7500,
        has_audio: true,
        video: { play_url: 'https://cdn.example.com/video/abc.mp4?x=1', cover: 'https://cdn.example.com/cover.jpg' },
      },
    ],
  },
};

const byId = (id) => findObjectsByKeyValue(apiResponse, ['draft_id', 'item_id', 'id'], id)[0];
const PK = ['prompt', 'text', 'description'];

assert.equal(extractPrompt(byId('A1'), PK), '一只戴眼镜的橘猫，水彩风格');
assert.equal(extractPrompt(byId('A2'), PK), '赛博朋克城市夜景');
assert.equal(extractPrompt(byId('A3'), PK), '没有 prompt 字段时退到 description');
assert.equal(findObjectsByKeyValue(apiResponse, ['draft_id'], 'ZZZ').length, 0);

const v = byId('V1');
assert.equal(findVideoUrl(v), 'https://cdn.example.com/video/abc.mp4?x=1');
assert.equal(findDuration(v), 7.5);
assert.equal(findAspectRatio(v), '16:9');
assert.equal(numberToRatio(9 / 16), '9:16');
assert.equal(numberToRatio(1.78), '16:9');
assert.equal(numberToRatio(0.7), '0.7');

// 视频地址不应误取封面
assert.equal(findVideoUrl({ video: { cover: 'https://cdn.example.com/c.webp', url: 'https://x/v.mp4' } }), 'https://x/v.mp4');
// 时长：毫秒→秒，纯数字字符串
assert.equal(findDuration({ duration: '12000' }), 12);

console.log('adapters selftest: all passed');
