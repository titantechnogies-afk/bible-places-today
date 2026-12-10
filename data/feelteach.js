/* JUST ONE MORE LORD — "How are you feeling today?" pop-up teachings.
   Each one: a hook question, a Bible power story, the finished work of Jesus, one scripture (NKJV) and a declaration to rest in.
   Keyed by the id of a feeling in LOVE.feel (data/love.js). Written for this app in our own words; test everything with Scripture (Acts 17:11). */
(function () {
const rejected = {
  q: 'Feeling alone or rejected?',
  sref: 'John 4:1-42',
  story: 'A Samaritan woman came to the well at noon, when no one else would be there to see her. But Jesus “needed to go through Samaria.” He went out of His way for the one woman nobody wanted, and she ran back to her town transformed.',
  fw: 'On the cross Jesus cried, “My God, My God, why have You forsaken Me?” (Matthew 27:46). He was forsaken so that you never would be. Your life is now hidden with Christ in God (Colossians 3:3). Your acceptance doesn’t depend on what people think of you. God sees you in His Son, and He is fully pleased.',
  vref: 'Ephesians 1:6',
  vt: '…He made us accepted in the Beloved.',
  rest: 'Jesus was rejected so I could be accepted. I am wanted, chosen and loved.'
};
window.JOM_FEEL_TEACH = {
  money: {
    q: 'Stressing about finances?',
    sref: '2 Kings 4:1-7',
    story: 'A widow was about to lose her two sons to her creditors, and all she had was one jar of oil. Elisha asked her, “What do you have in the house?” She poured that little oil into every jar she could borrow, and it kept flowing until there were no empty jars left. She sold it, paid the debt and lived on the rest.',
    fw: 'Provision isn’t a reward for giving enough, praying enough or being good enough. On the cross Jesus took your lack so that you could share in His abundance. You are not begging God to notice your need. In Christ He has already blessed you with every spiritual blessing (Ephesians 1:3). Your part is to trust Him and receive.',
    vref: '2 Corinthians 8:9',
    vt: 'Though He was rich, yet for your sakes He became poor, that you through His poverty might become rich.',
    rest: 'Father, thank You that my provision was settled at the cross. I am not a beggar. I am Your child.'
  },
  afraid: {
    q: 'Overwhelmed by fear?',
    sref: 'Mark 4:35-41',
    story: 'The storm was so violent that the boat was filling with water. Jesus was asleep on a cushion, not because He didn’t care, but because He was at perfect rest in His Father. He stood up and spoke three words: “Peace, be still!” And there was a great calm.',
    fw: 'At its root, fear expects punishment or abandonment. But the punishment for your sin already fell on Jesus. Through His death He destroyed the devil’s power and set free everyone who lived in fear (Hebrews 2:14-15). God isn’t angry with you, so there is nothing left to dread. The same peace Jesus had in the boat now lives in you.',
    vref: '1 John 4:18',
    vt: 'There is no fear in love; but perfect love casts out fear.',
    rest: 'I am loved, not punished. Jesus is in my boat, and His peace is mine.'
  },
  sick: {
    q: 'Battling sickness?',
    sref: 'Mark 5:25-34',
    story: 'For twelve years a woman had been bleeding. She had spent everything she had and only grew worse. She pushed through the crowd, touched the hem of His garment and was healed instantly. Jesus didn’t scold her. He called her “Daughter.”',
    fw: 'Sickness is not God’s will for you, and it is not His tool to teach you. Jesus went about healing all who were oppressed by the devil (Acts 10:38), and He came to destroy the works of the devil (1 John 3:8). At the cross He carried your sickness in His body at the same time He carried your sin. He redeemed you from the curse, and sickness was part of that curse (Galatians 3:13; Deuteronomy 28). He disarmed every power and triumphed over it (Colossians 2:15). That is why Peter says you “were healed”, in the past tense. Sickness is a defeated enemy. You are not begging God to heal you. You are enforcing what Jesus already won, with the authority He gave you in His name (Mark 16:17-18; Luke 10:19).',
    vref: 'Isaiah 53:5',
    vt: 'But He was wounded for our transgressions, He was bruised for our iniquities; the chastisement for our peace was upon Him, and by His stripes we are healed.',
    more: [
      ['1 Peter 2:24', '…who Himself bore our sins in His own body on the tree… by whose stripes you were healed.'],
      ['Matthew 8:17', 'He Himself took our infirmities and bore our sicknesses.'],
      ['Galatians 3:13', 'Christ has redeemed us from the curse of the law, having become a curse for us.'],
      ['Colossians 2:15', 'Having disarmed principalities and powers, He made a public spectacle of them, triumphing over them in it.'],
      ['1 John 3:8', 'For this purpose the Son of God was manifested, that He might destroy the works of the devil.'],
      ['Romans 8:11', 'He who raised Christ from the dead will also give life to your mortal bodies through His Spirit who dwells in you.']
    ],
    moreH: 'Sickness was defeated at the cross',
    restH: '⚡ Speak to it in Jesus’ name',
    rest: 'Sickness, I speak to you in the name of Jesus Christ. You were defeated at the cross. Jesus bore you in His body, so you have no right to stay in mine. I command you to leave my body now, in Jesus’ name! Pain, go! Every cell, organ and system in my body, be made whole and work the way God created you to work. By His stripes I was healed. Father, thank You. It is done. Amen.'
  },
  guilty: {
    q: 'Weighed down by guilt?',
    sref: 'John 8:1-11',
    story: 'They dragged a woman before Jesus, caught in sin, with stones in their hands. One by one her accusers walked away. Then Jesus said, “Neither do I condemn you; go and sin no more.” He gave the forgiveness first, and the freedom followed.',
    fw: 'Jesus said “It is finished!” (John 19:30), and He meant it. One sacrifice paid for every sin: past, present and future. Then He sat down, because the work was complete (Hebrews 10:12). God isn’t keeping a record against you. He made Jesus to be sin so that you could become His righteousness. When you mess up, you don’t fall out of His love. You run straight into it.',
    vref: 'Hebrews 10:14',
    vt: 'For by one offering He has perfected forever those who are being sanctified.',
    rest: 'I am not my past. I am the righteousness of God in Christ.'
  },
  rejected: rejected,
  lonely: rejected,
  tired: {
    q: 'Exhausted and done?',
    sref: '1 Kings 19:1-8',
    story: 'Elijah was so worn out that he lay under a tree and asked God to let him die. God sent no lecture. He sent an angel with warm bread and water, let him sleep, and then fed him again.',
    fw: 'Much of our tiredness comes from trying to earn what Jesus already finished: God’s approval, our worth, our victory. The new covenant doesn’t say “work hard, then rest.” It says rest in what is done, and life flows from there. Jesus sat down at the Father’s right hand, and you are seated with Him (Ephesians 2:6). You live from victory, not for it.',
    vref: 'Hebrews 4:10',
    vt: 'For he who has entered His rest has himself also ceased from his works as God did from His.',
    rest: 'I don’t have to carry this. Jesus finished it, and I rest in Him.'
  }
};
window.JOM_FEEL_ORDER = ['money', 'afraid', 'sick', 'guilty', 'rejected', 'tired'];
})();
