"""Who to sculpt: twenty-one rivals and eight bodies for the player to choose from."""

EURO = {'caucasian': 1}
AFRO = {'african': 1}
ASIA = {'asian': 1}


def mix(**k):
    return k


def man(**k):
    return {'male': 1, 'age': 0.5, 'muscle': 0.74, 'weight': 0.42, 'height': 0.5, 'ideal': 0.75, **k}


def woman(**k):
    return {'male': 0, 'age': 0.5, 'muscle': 0.66, 'weight': 0.42, 'height': 0.5, 'ideal': 0.75, **k}


NOSE_W = 'nose/nose-scale-horiz-|incr|decr'
NOSE_L = 'nose/nose-scale-vert-|incr|decr'
HUMP = 'nose/nose-hump-|incr|decr'
CHIN_W = 'chin/chin-width-|incr|decr'
CHIN_P = 'chin/chin-prominent-|incr|decr'
JAW = 'chin/chin-jaw-drop-|incr|decr'
MOUTH = 'mouth/mouth-scale-horiz-|incr|decr'
SMILE = 'mouth/mouth-angles-|up|down'
HEAD_W = 'head/head-scale-horiz-|incr|decr'
HEAD_H = 'head/head-scale-vert-|incr|decr'
FAT = 'head/head-fat-|incr|decr'
BONES_L = 'cheek/l-cheek-bones-|incr|decr'
BONES_R = 'cheek/r-cheek-bones-|incr|decr'
LIPS_U = 'mouth/mouth-upperlip-volume-|incr|decr'
LIPS_L = 'mouth/mouth-lowerlip-volume-|incr|decr'
BROW = 'eyebrows/eyebrows-angle-|up|down'


def cheeks(v):
    return {BONES_L: v, BONES_R: v}


PEOPLE = {
    # Bodies offered to the player.
    'you-1': man(race=EURO, height=0.52, detail={SMILE: 0.3, CHIN_P: 0.2}),
    'you-2': man(race=AFRO, height=0.56, muscle=0.78, detail={SMILE: 0.25, **cheeks(0.3)}),
    'you-3': man(race=ASIA, height=0.5, muscle=0.7, detail={SMILE: 0.3, JAW: 0.2}),
    'you-4': man(race=mix(asian=0.45, caucasian=0.55), height=0.5, detail={HUMP: 0.3, SMILE: 0.25}),
    'you-5': woman(race=EURO, height=0.52, detail={SMILE: 0.35, **cheeks(0.2)}),
    'you-6': woman(race=AFRO, height=0.52, detail={SMILE: 0.3, **cheeks(0.3)}),
    'you-7': woman(race=ASIA, height=0.48, detail={SMILE: 0.35}),
    'you-8': woman(race=mix(african=0.4, caucasian=0.35, asian=0.25), height=0.55, muscle=0.72, detail={SMILE: 0.3}),
    # The Cellar
    'marjorie': woman(race=EURO, age=0.95, muscle=0.42, weight=0.5, height=0.44, ideal=0.35, detail={SMILE: 0.7, FAT: 0.2}),
    'dev': man(race=mix(asian=0.35, caucasian=0.65), age=0.56, muscle=0.58, weight=0.46, height=0.48, ideal=0.5, detail={HUMP: 0.4, NOSE_L: 0.2, 'eyes/l-eye-bag-incr': 0.6, 'eyes/r-eye-bag-incr': 0.6}),
    'gus': man(race=EURO, age=0.8, muscle=0.72, weight=0.92, height=0.5, ideal=0.2, detail={FAT: 0.5, NOSE_W: 0.5, CHIN_W: 0.6, 'stomach/stomach-tone-decr': 0.5}),
    # Riverside
    'poppy': woman(race=EURO, muscle=0.6, weight=0.32, height=0.5, detail={SMILE: 0.6, HEAD_H: 0.1, NOSE_L: -0.3, FAT: 0.1}),
    'oyelaran': woman(race=AFRO, age=0.66, muscle=0.7, weight=0.5, height=0.55, detail={JAW: 0.3, **cheeks(0.4)}),
    'bruno': man(race=EURO, age=0.52, muscle=0.9, weight=0.5, height=0.56, ideal=0.9, detail={CHIN_W: 0.5, JAW: 0.4, SMILE: 0.4}),
    # Rally Club
    'isla': woman(race=EURO, muscle=0.6, weight=0.4, height=0.48, detail={FAT: 0.2, NOSE_W: -0.3, SMILE: 0.4}),
    'theo': man(race=EURO, muscle=0.72, weight=0.38, height=0.53, detail={HUMP: 0.5, NOSE_L: 0.4, MOUTH: 0.3, SMILE: 0.6}),
    'priya': woman(race=mix(asian=0.4, caucasian=0.6), muscle=0.64, weight=0.4, height=0.5, detail={HUMP: 0.2, LIPS_L: 0.3, BROW: 0.3}),
    # Grand Terminus
    'callum': man(race=EURO, muscle=0.8, weight=0.45, height=0.55, detail={CHIN_P: 0.4, NOSE_L: 0.2}),
    'mei': woman(race=mix(asian=0.5, african=0.5), muscle=0.64, weight=0.38, height=0.47, detail={**cheeks(0.3)}),
    'viktor': man(race=EURO, age=0.62, muscle=0.98, weight=0.56, height=0.6, ideal=0.8, detail={CHIN_W: 0.8, JAW: 0.6, HEAD_W: 0.2, SMILE: -0.4, BROW: -0.5}),
    # Pyramids
    'tamer': man(race=mix(caucasian=0.6, african=0.4), age=0.54, muscle=0.76, weight=0.44, height=0.53, detail={HUMP: 0.6, NOSE_L: 0.3, SMILE: 0.3}),
    'idris': man(race=AFRO, muscle=0.76, weight=0.3, height=0.57, ideal=0.95, detail={HEAD_W: -0.2, **cheeks(0.5)}),
    'layla': woman(race=mix(caucasian=0.55, african=0.45), muscle=0.7, weight=0.4, height=0.54, detail={HUMP: 0.3, **cheeks(0.4), LIPS_L: 0.3, BROW: 0.3}),
    # Neon Roof
    'juno': woman(race=ASIA, muscle=0.64, weight=0.36, height=0.47, detail={FAT: 0.1, SMILE: 0.2, LIPS_U: 0.2}),
    'santi': man(race=mix(caucasian=0.6, asian=0.25, african=0.15), muscle=0.84, weight=0.4, height=0.52, detail={SMILE: 0.8, MOUTH: 0.4, HUMP: 0.2}),
    'kit': man(race=ASIA, muscle=0.66, weight=0.34, height=0.54, detail={HEAD_W: -0.2, SMILE: -0.2}),
    # World Final
    'astrid': woman(race=EURO, muscle=0.8, weight=0.4, height=0.62, ideal=0.95, detail={CHIN_P: 0.3, JAW: 0.3, NOSE_L: 0.2, SMILE: -0.1}),
    'kwame': man(race=AFRO, age=0.54, muscle=1.0, weight=0.5, height=0.57, ideal=0.95, detail={CHIN_W: 0.5, JAW: 0.4}),
    'zara': woman(race=mix(african=0.65, caucasian=0.35), muscle=0.8, weight=0.38, height=0.6, ideal=1, detail={**cheeks(0.6), CHIN_P: 0.2, LIPS_L: 0.2, BROW: 0.4}),
}
