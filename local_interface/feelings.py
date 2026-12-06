"""Visual interpretations for common Chinese expressions used in artwork search."""
import re
from feeling_samples import GROUPS

SCENES = (
    ('伤心 难过 悲伤 伤感 哀伤 悲痛 心碎 委屈 哭泣 想哭',
     'a grieving person with bowed head and hands covering their face'),
    ('生气 愤怒 恼火 发火 暴躁 气愤 争吵 吵架 怒气',
     'an angry face, a clenched fist and an argument between figures'),
    ('任性 倔强 不服气 固执 叛逆 闹脾气 耍脾气 不听话',
     'a defiant figure with crossed arms and a turned head, a child refusing to comply'),
    ('孤独 孤单 一个人 独处 寂寞 落寞',
     'a lone seated figure in an empty room, a person apart from others'),
    ('亲情 家庭 家人 一家人 团聚',
     'a family portrait with parents and children gathered closely together'),
    ('友情 友谊 朋友 好朋友 伙伴 陪伴',
     'friends sitting side by side in conversation, companions walking together'),
    ('爱情 恋爱 恋人 情侣 相爱 爱人',
     'a romantic couple embracing tenderly or holding hands, two lovers'),
    ('母亲 妈妈 母爱 母子 母女',
     'a mother cradling her infant, a woman tenderly holding a small child'),
    ('孩子 儿童 小孩 小朋友 童年',
     'children playing together, a child with a toy, a portrait of a child'),
    ('父亲 爸爸 父爱 父子 父女',
     'a father carrying a child, a man and child walking hand in hand'),
    ('开心 快乐 高兴 喜悦 欢喜 兴奋',
     'laughing faces, lively dancing figures and people celebrating together'),
    ('害怕 恐惧 惊恐 紧张 焦虑 不安',
     'a frightened figure recoiling, raised protective hands and tense shoulders'),
    ('思念 想你 想念 惦记 怀念',
     'a person waiting by a window and looking into the distance, an unread letter'),
    ('温柔 安慰 关爱 心疼 温暖',
     'one figure comforting another, a gentle hand resting on a shoulder'),
    ('平静 安静 宁静 放松',
     'a calm resting figure, a quiet landscape and still water'),
    ('羞涩 害羞 害臊 尴尬',
     'a shy figure with eyes downcast and hands held close to the face'),
    ('嫉妒 吃醋 羡慕',
     'a figure watching two other people from a distance, a sideways glance'),
    ('希望 期待 憧憬',
     'a figure reaching toward daylight at an open window'),
    ('失落 沮丧 失望 无助 绝望',
     'a slumped figure sitting with lowered head and limp hands'),
    ('告别 离别 分别 分手',
     'two people parting, one figure looking back as the other walks away'),
    ('惊讶 吃惊 惊喜',
     'a surprised face with raised eyebrows and hands lifted to the cheeks'),
    ('感动 感激 感谢 谢谢',
     'two people clasping hands in gratitude, a tender exchange'),
)

MOVEMENTS = (
    ('起身 站起来 起立 站起|stand up|standing up|get up|rise from a chair', 'a seated person rising from a chair, a human figure standing upright'),
    ('坐下 坐着 坐姿|sit down|sit|seated', 'a human figure sitting on a chair with bent knees'),
    ('下蹲 蹲下 蹲着 跪下|squat|crouch|kneel', 'a crouching or kneeling human figure with bent knees'),
    ('弯腰 鞠躬 低头|bow|bend down', 'a human figure bending forward with their head lowered'),
    ('转身 回头 转圈|turn around|spin|look back', 'a figure twisting at the waist and looking over their shoulder'),
    ('伸手 伸展 展开双臂 张开双臂 举手 挥手|reach out|reach|open arms|wave|raise a hand', 'a human figure reaching outward with an outstretched arm'),
    ('收拢双臂 抱臂 双手交叉|fold arms|cross arms', 'a figure with arms folded close to their chest'),
    ('走路 行走 散步|walk|walking', 'a human figure walking in mid stride'),
    ('跑步 奔跑 冲刺|run|running|sprint', 'a human figure running with arms and legs in motion'),
    ('跳起来 跳跃 跳高|jump|jump up|leap', 'a human figure leaping with bent knees and raised arms'),
    ('跳舞 舞蹈|dance|dancing', 'a dancing figure with expressive arms'),
    ('躺下 躺着 侧卧|lie down|recline', 'a reclining figure lying horizontally'),
    ('鼓掌 拍手|clap|clapping', 'a figure bringing both hands together to applaud'),
    ('停下 保持不动 静止|hold still|stand still', 'a still human figure standing upright'),
)


def visual_prompts(query, aliases):
    direct = {k.casefold(): v for k, v in aliases.items()}
    for words, scene in SCENES:
        direct.update(dict.fromkeys(words.split(), scene))
    for group in GROUPS:
        for words, scene in group:
            direct.update(dict.fromkeys(words.split(), scene))
    for labels, scene in MOVEMENTS:
        chinese, *english = labels.split('|')
        direct.update(dict.fromkeys(chinese.split()+english, scene))
    query = query.strip()
    if query.casefold() in direct:
        return [direct[query.casefold()]]
    if not re.search(r'[\u3400-\u9fff]', query):
        return [query] if query else []

    chinese_keys = sorted((key for key in direct if re.search(r'[\u3400-\u9fff]', key)),
                          key=len, reverse=True)
    matcher = re.compile('|'.join(map(re.escape, chinese_keys)))
    prompts = []
    for clause in re.split(r'[、，,。！？!?；;/]+', query):
        matches = list(matcher.finditer(clause))
        prompts.extend(direct[match[0]] for match in matches)
        english = re.sub(r'[\u3400-\u9fff]+', ' ', clause).strip()
        if re.search('[a-zA-Z]', english):
            prompts.append(english)
    return (list(dict.fromkeys(prompts)) or ([query] if query else []))[:12]


# Common indirect expressions whose literal wording makes a poor image query.
INDIRECT_SCENES = (
    (r'说不上|不知道怎么说|不知怎么说|有点那种|就那种|就那样|不知道什么感觉|hard to put into words|that sort of feeling',
     'a thoughtful figure pausing in silence'),
    (r'心里堵|心里发闷|胸口.{0,3}(堵|闷)|压着.{0,4}石头|提不起劲|heavy inside|a weight on my chest',
     'a seated figure with hunched shoulders and hands close to the chest'),
    (r'人很多.{0,12}(孤单|隔着|融不进)|人群.{0,12}(隔着|融不进|之外)|隔着.{0,4}玻璃|alone in a crowd',
     'a person separated from a crowd by a window or partition'),
    (r'想靠近.{0,12}(退|不敢|犹豫)|进一步.{0,8}退|want to get closer.{0,25}(scared|afraid|away)',
     'two figures reaching toward each other across a small gap'),
    (r'散场|走光了|热闹过后|空落落|空荡荡|after everyone left|empty after',
     'an empty hall with rows of chairs and a lone figure near the exit'),
    (r'像做梦|不真实|恍惚|迷迷糊糊|像隔着雾|feels like a dream',
     'a distant figure in a hazy interior with soft light'),
    (r'快撑不住|快绷不住|绷着|说不出的累|barely holding it together',
     'a tired person leaning against a wall with their head lowered'),
    (r'表面.{0,6}(没事|在笑)|装作.{0,5}(没事|开心)|笑不出来|smiling on the outside',
     'a portrait with a faint smile and downcast eyes'),
    (r'卡在中间|两头都不|进退两难|走也不是|留也不是|caught in between',
     'a figure pausing between two doorways'),
    (r'想躲一会|躲一躲|缩起来|想消失一会|want to hide for a while',
     'a figure curled inward in a quiet sheltered corner'),
    (r'没什么特别|脑子一片空白|脑子空空|发愣|nothing in my head',
     'a still figure gazing into an empty space'),
)


def indirect_prompts(query):
    return [cue for pattern,cue in INDIRECT_SCENES if re.search(pattern,query,re.I)]
