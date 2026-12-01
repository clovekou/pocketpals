// Home-screen dialogue, Mystery Dungeon style: what the partner says when it's tapped, fed, played with, washed,
// put to rest, levels up, or when one of its needs is low. Lines depend on the Pokémon's nature.
//   PP.DIALOGS[nature][event] = [ dialog, dialog, … ]   one is picked at random
//   dialog = [ [emotion, text], [emotion, text], … ]    one page per pair; the portrait changes with each page
// Emotions are the portrait names in PP.EMOTIONS (a missing one falls back to Normal).
// {name} is the Pokémon's name, {trainer} the player's.
(function () {
  'use strict';
  window.PP = window.PP || {};
  PP.DIALOG_EVENTS = ['tap', 'feed', 'play', 'wash', 'rest', 'level', 'low'];
  // natures without their own lines yet borrow the closest personality
  PP.DIALOG_FALLBACK = { lonely: 'timid', adamant: 'brave', naughty: 'sassy', bold: 'brave', docile: 'hardy', relaxed: 'lax',
    impish: 'quirky', hasty: 'jolly', serious: 'modest', naive: 'quirky', mild: 'modest', quiet: 'modest', bashful: 'timid',
    rash: 'brave', calm: 'modest', gentle: 'timid', sassy: 'sassy', careful: 'modest' };
  PP.DIALOGS = {

    // Hardy: steady, honest, a good friend
    hardy: {
      tap: [
        [['Normal', 'Hey, {trainer}! Need something?']],
        [['Happy', 'Heh, I was just thinking about you!'], ['Normal', 'Ready for whatever comes next?']],
        [['Determined', 'I feel strong today. Let’s make it count!']],
      ],
      feed: [
        [['Happy', 'Thanks! That really hits the spot.']],
        [['Joyous', 'Mmm! Good food makes everything better!']],
        [['Normal', 'Nom… nom…'], ['Happy', 'Okay, I’m fired up again!']],
      ],
      play: [
        [['Joyous', 'Ha ha! Again! Let’s go again!']],
        [['Happy', 'Playing with you is the best part of my day.']],
        [['Determined', 'You won’t catch me that easily!'], ['Joyous', '…Okay, you got me. Ha ha!']],
      ],
      wash: [
        [['Happy', 'Ahh, all clean! I feel brand new!']],
        [['Surprised', 'Whoa, cold!'], ['Happy', 'Ha ha… actually, that’s nice.']],
      ],
      rest: [
        [['Sigh', 'Phew… a short nap sounds good.']],
        [['Normal', 'I’ll rest up so we can go further tomorrow.'], ['Sigh', 'Zzz…']],
      ],
      level: [
        [['Joyous', 'I did it! I’m getting stronger!'], ['Determined', 'Let’s keep going, {trainer}!']],
        [['Inspired', 'I can feel new power inside me!']],
      ],
      low: [
        [['Worried', 'Um… {trainer}? I’m not feeling my best.']],
        [['Sad', 'Could you look after me a little? Just for a bit.']],
      ],
    },

    // Jolly: cheerful, energetic, always moving
    jolly: {
      tap: [
        [['Joyous', 'Hiya! Hiya! What are we doing today?!']],
        [['Happy', 'Tee-hee! That tickles!']],
        [['Inspired', 'Hey hey, {trainer}! Let’s go on an adventure!'], ['Joyous', 'Right now! Come on!']],
        [['Surprised', 'Oh! You found me!'], ['Happy', 'Now it’s your turn to hide!']],
      ],
      feed: [
        [['Joyous', 'Yummy yummy yummy!']],
        [['Happy', 'Wow, this is delicious!'], ['Inspired', 'Is there more? Can I have more?']],
        [['Joyous', 'Food time is the BEST time!']],
      ],
      play: [
        [['Joyous', 'Wheee! This is so much fun!']],
        [['Happy', 'Catch me if you can! Ha ha ha!']],
        [['Inspired', 'Let’s play forever and ever!'], ['Dizzy', 'Whoa… okay… maybe a little break…']],
      ],
      wash: [
        [['Joyous', 'Splish splash! Bubbles everywhere!']],
        [['Happy', 'Look how shiny I am now!']],
      ],
      rest: [
        [['Sigh', 'Aww, already? I’m not even tir… *yawn*']],
        [['Happy', 'Okay! But wake me up for the fun stuff!']],
      ],
      level: [
        [['Joyous', 'Yahoo! I leveled up!'], ['Inspired', 'Did you see that? Did you SEE that?!']],
        [['Joyous', 'Stronger, faster, happier! That’s me!']],
      ],
      low: [
        [['Sad', 'Hey… I don’t feel very bouncy right now…']],
        [['Teary-Eyed', '{trainer}… can we do something fun together?']],
      ],
    },

    // Timid: shy, nervous, very sweet once it trusts you
    timid: {
      tap: [
        [['Surprised', 'Eep!'], ['Worried', 'Oh… it’s just you, {trainer}. Phew…']],
        [['Worried', 'U-um… hello…']],
        [['Happy', 'I… I’m glad you’re here.']],
        [['Sigh', 'Sorry… I get scared easily.'], ['Happy', 'But I’m not scared of you.']],
      ],
      feed: [
        [['Worried', 'Is this… really for me?'], ['Happy', 'Th-thank you…']],
        [['Happy', 'It’s… really good. Thank you, {trainer}.']],
      ],
      play: [
        [['Worried', 'I-I’m not very good at this…'], ['Happy', '…but it’s fun with you!']],
        [['Surprised', 'Ah! I caught it! I actually caught it!']],
        [['Happy', 'Hee hee… can we play again later?']],
      ],
      wash: [
        [['Worried', 'Not too much water, please…'], ['Happy', '…Oh. That’s actually nice.']],
        [['Happy', 'I feel all fresh now…']],
      ],
      rest: [
        [['Sigh', 'Will you… stay nearby while I sleep?']],
        [['Happy', 'I feel safe when you’re here. Good night…']],
      ],
      level: [
        [['Surprised', 'I… I got stronger?'], ['Teary-Eyed', 'Maybe I can be brave too…']],
        [['Happy', 'I won’t be a scaredy-cat forever! I promise!']],
      ],
      low: [
        [['Teary-Eyed', '{trainer}… I don’t feel so good…']],
        [['Worried', 'I didn’t want to bother you, but…'], ['Sad', 'Could you help me?']],
      ],
    },

    // Brave: bold, fearless, a little reckless
    brave: {
      tap: [
        [['Determined', 'What’s up? Is there a fight?']],
        [['Shouting', 'I’m ready for anything! Bring it on!']],
        [['Normal', 'Hmph. Just checking on me?'], ['Happy', '…Thanks.']],
      ],
      feed: [
        [['Determined', 'Fuel for battle! Nom nom!']],
        [['Happy', 'Good. Now I’m twice as strong!']],
        [['Shouting', 'MORE! I need MORE power!']],
      ],
      play: [
        [['Determined', 'Training time! Don’t go easy on me!']],
        [['Joyous', 'Ha ha! You call that a challenge?']],
      ],
      wash: [
        [['Angry', 'A bath? Warriors don’t need baths!'], ['Sigh', '…Fine. Just this once.']],
        [['Normal', 'Clean fur for the next battle. Good thinking.']],
      ],
      rest: [
        [['Sigh', 'Rest is part of training too, I guess.']],
        [['Determined', 'I’ll sleep now so I can fight harder later!']],
      ],
      level: [
        [['Shouting', 'YES! Feel my power!'], ['Determined', 'Nobody can stop us now, {trainer}!']],
        [['Inspired', 'Stronger! I knew I could do it!']],
      ],
      low: [
        [['Pain', 'Ngh… I’m fine! Totally fine…'], ['Sad', '…Okay. Maybe not totally.']],
        [['Worried', 'Even the bravest need a break… right?']],
      ],
    },

    // Lax: laid-back, sleepy, easygoing
    lax: {
      tap: [
        [['Sigh', 'Mmh…? Oh, hey…']],
        [['Normal', 'Five more minutes…']],
        [['Happy', 'Heh… you’re pretty nice to have around.'], ['Sigh', '*yawn*']],
      ],
      feed: [
        [['Happy', 'Snacks… my favorite thing…']],
        [['Joyous', 'Oh, now we’re talking!'], ['Sigh', 'Nap after this. Definitely.']],
      ],
      play: [
        [['Sigh', 'Play…? Okay… but slowly.']],
        [['Happy', 'Heh… that was kinda fun, actually.']],
        [['Dizzy', 'Too… much… running…']],
      ],
      wash: [
        [['Happy', 'Warm water… so cozy…']],
        [['Sigh', 'Ahh… I could fall asleep right here…']],
      ],
      rest: [
        [['Joyous', 'Finally! The best part of the day!']],
        [['Happy', 'Nap time is happy time… Zzz…']],
      ],
      level: [
        [['Surprised', 'Huh? I leveled up?'], ['Happy', 'Cool… I didn’t even try that hard.']],
        [['Normal', 'Stronger… neat. Can I nap now?']],
      ],
      low: [
        [['Sigh', 'Ugh… I’m running on empty…']],
        [['Sad', '{trainer}… a little help… please…']],
      ],
    },

    // Modest: thoughtful, polite, curious
    modest: {
      tap: [
        [['Normal', 'Oh, hello, {trainer}. I was just thinking.']],
        [['Inspired', 'Did you know the stars change with the seasons?'], ['Happy', 'Fascinating, isn’t it?']],
        [['Happy', 'Thank you for always looking out for me.']],
      ],
      feed: [
        [['Happy', 'How kind of you. Thank you.']],
        [['Inspired', 'Hmm… a well-balanced meal! Very good choice.']],
      ],
      play: [
        [['Happy', 'A game? I suppose a little fun is healthy.']],
        [['Joyous', 'Oh my! I didn’t expect that to be so exciting!']],
      ],
      wash: [
        [['Happy', 'Cleanliness keeps the mind clear. Thank you.']],
        [['Normal', 'Ah, refreshing. Much better.']],
      ],
      rest: [
        [['Sigh', 'A rested mind is a sharp mind.']],
        [['Normal', 'I’ll close my eyes for a while. Good night, {trainer}.']],
      ],
      level: [
        [['Inspired', 'I’ve learned so much! I can feel it.']],
        [['Happy', 'Steady progress. I’m proud of us, {trainer}.']],
      ],
      low: [
        [['Worried', 'Pardon me, {trainer}… I’m afraid I’m not at my best.']],
        [['Sad', 'I hate to ask… but could you help me?']],
      ],
    },

    // Sassy: proud, cheeky, secretly affectionate
    sassy: {
      tap: [
        [['Angry', 'Hey! Don’t just poke me!'], ['Normal', '…Hmph. What do you want?']],
        [['Normal', 'Oh, it’s you. I guess that’s fine.']],
        [['Sigh', 'You’re lucky I like you.']],
        [['Happy', 'Missed me? Of course you did.']],
      ],
      feed: [
        [['Normal', 'Hmm… not bad.'], ['Happy', '…Okay, it’s really good. Don’t tell anyone.']],
        [['Sigh', 'Took you long enough.']],
      ],
      play: [
        [['Normal', 'I’m only playing because I’m bored.'], ['Joyous', '…Ha ha! Okay, this is fun!']],
        [['Determined', 'I’ll win. I always win.']],
      ],
      wash: [
        [['Angry', 'Hey, careful with the fur!']],
        [['Happy', 'Hmph. I do look fabulous now.']],
      ],
      rest: [
        [['Sigh', 'Fine, I’ll nap. But only because I want to.']],
        [['Normal', 'Don’t make noise while I sleep. Got it?']],
      ],
      level: [
        [['Happy', 'Obviously. Did you expect less?']],
        [['Joyous', 'Ha! I’m amazing!'], ['Normal', '…You did okay too, {trainer}.']],
      ],
      low: [
        [['Angry', 'Hey! Are you ignoring me?!']],
        [['Sad', 'I’m not saying I need you…'], ['Teary-Eyed', '…but I kinda do right now.']],
      ],
    },

    // Quirky: odd, unpredictable, says random things
    quirky: {
      tap: [
        [['Surprised', 'Whoa! Was that you, or a ghost?']],
        [['Inspired', 'I just had a great idea!'], ['Stunned', '…And it’s gone.']],
        [['Happy', 'Do you think clouds taste like cotton candy?']],
        [['Dizzy', 'I spun around twenty times. The world is wobbly.']],
      ],
      feed: [
        [['Joyous', 'Food! My old enemy! We meet again!'], ['Happy', '…I won. Nom.']],
        [['Surprised', 'Is this a berry or a tiny planet?']],
      ],
      play: [
        [['Joyous', 'New game! The floor is lava!']],
        [['Inspired', 'I invented a dance. Watch!'], ['Dizzy', '…Okay, it needs work.']],
      ],
      wash: [
        [['Happy', 'Bubbles are just tiny flying baths!']],
        [['Surprised', 'I’m clean! Who even am I?']],
      ],
      rest: [
        [['Sigh', 'I’m going to dream about pancakes.']],
        [['Normal', 'If I sleepwalk, follow me. It’ll be an adventure.']],
      ],
      level: [
        [['Stunned', 'Wait, I leveled up?'], ['Joyous', 'Party! Everybody dance!']],
        [['Inspired', 'Level up! I can feel my brain getting bigger!']],
      ],
      low: [
        [['Dizzy', 'My tummy is making whale noises…']],
        [['Sad', 'I feel like a deflated balloon…']],
      ],
    },
  };
})();
