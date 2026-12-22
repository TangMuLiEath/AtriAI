// 适配器逻辑的离线自检：node extension/selftest.js
const { findObjectsByKeyValue, extractPrompt } = require('./adapters.js');
const assert = require('node:assert');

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
    ],
  },
};

const a1 = findObjectsByKeyValue(apiResponse, ['draft_id', 'item_id', 'id'], 'A1')[0];
assert.equal(extractPrompt(a1, ['prompt', 'text', 'description']), '一只戴眼镜的橘猫，水彩风格');

const a2 = findObjectsByKeyValue(apiResponse, ['draft_id', 'item_id', 'id'], 'A2')[0];
assert.equal(extractPrompt(a2, ['prompt', 'text', 'description']), '赛博朋克城市夜景');

const a3 = findObjectsByKeyValue(apiResponse, ['draft_id', 'item_id', 'id'], 'A3')[0];
assert.equal(extractPrompt(a3, ['prompt', 'text', 'description']), '没有 prompt 字段时退到 description');

assert.equal(findObjectsByKeyValue(apiResponse, ['draft_id'], 'ZZZ').length, 0);

// 避免把非作品的 id 误匹配：只返回值完全相等的对象
const mixed = { list: [{ id: 1, name: 'x' }, { id: 2, prompt: 'p' }] };
assert.equal(findObjectsByKeyValue(mixed, ['id'], '2')[0].prompt, 'p');

console.log('adapters selftest: all passed');
