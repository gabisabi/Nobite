/**
 * shared/heuristics.js — local URL / domain risk scoring engine + brand list.
 *
 * Pure functions only: no network, no storage, no DOM. The same file runs in
 * content scripts, the service worker, extension pages and Node (unit tests),
 * so it is a classic script that hangs one object off `globalThis.Nobite`
 * (declared content scripts cannot be ES modules).
 *
 * Every check adds points and a plain-English reason. The score is the capped
 * sum. A low score means "no local red flags", never "verified safe".
 */
(() => {
  'use strict';
  const root = (globalThis.Nobite ??= {});
  if (root.heuristics) return;

  // ───────────────────────────── Tunables ─────────────────────────────

  const THRESHOLDS = Object.freeze({ caution: 30, danger: 60 });
  const LEVEL_LABELS = Object.freeze({ safe: 'Safe', caution: 'Caution', danger: 'Danger' });
  const TAG_LABELS = Object.freeze({
    trusted: 'Trusted Brand',
    allowed: 'Custom Allowed',
    blocked: 'Custom Blocked',
    caution: 'Caution',
    unknown: 'Unknown',
  });

  // ───────────────────────────── Brand list ───────────────────────────

  // Google and Amazon run one storefront per country. Only these exact
  // suffixes count as official: google.xyz is NOT Google.
  const GOOGLE_SUFFIXES = new Set(
    ('com ac ad ae com.af com.ag al am co.ao com.ar as at com.au az ba com.bd be bf bg com.bh bi bj com.bn ' +
     'com.bo com.br bs bt co.bw by com.bz ca cat cd cf cg ch ci co.ck cl cm cn com.co co.cr com.cu cv com.cy ' +
     'cz de dj dk dm com.do dz com.ec ee com.eg es com.et fi com.fj fm fr ga ge gg com.gh com.gi gl gm gr ' +
     'com.gt gy com.hk hn hr ht hu co.id ie co.il im co.in iq is it je com.jm jo co.jp co.ke com.kh ki kg ' +
     'co.kr com.kw kz la com.lb li lk co.ls lt lu lv com.ly co.ma md me mg mk ml com.mm mn com.mt mu mv mw ' +
     'com.mx com.my co.mz com.na com.ng com.ni ne nl no com.np nr nu co.nz com.om com.pa com.pe com.pg com.ph ' +
     'com.pk pl pn com.pr ps pt com.py com.qa ro ru rw com.sa com.sb sc se com.sg sh si sk com.sl sn so sm sr ' +
     'st com.sv td tg co.th com.tj tl tm tn to com.tr tt com.tw co.tz com.ua co.ug co.uk com.uy co.uz com.vc ' +
     'co.ve vg co.vi com.vn vu ws rs co.za co.zm co.zw').split(' ')
  );
  const AMAZON_SUFFIXES = new Set(
    ('com co.uk de fr it es ca in co.jp com.br com.mx com.au nl se pl sg ae sa eg com.tr com.be cn ie co.za').split(' ')
  );

  /**
   * To protect another brand, add an entry:
   *   keys     names attackers imitate (lowercase, letters/digits only)
   *   domains  registrable domains the brand really owns
   *   suffixes optional Set of country suffixes for `${keys[0]}.<suffix>`
   *   generic  keys that are also ordinary words -> fewer points, to limit
   *            false alarms such as steam-cleaning.example
   *   startOnly keys that must open a word: "icloud" is also the end of "huaweicloud"
   *   lookOnly keys compared only for character swaps, never as a plain word
   *            ("meta" appears in thousands of honest hostnames)
   */
  const BRANDS = [
    { id: 'google', name: 'Google', keys: ['google', 'gmail', 'youtube'], suffixes: GOOGLE_SUFFIXES,
      domains: ['google.com', 'gmail.com', 'youtube.com', 'youtu.be', 'googlemail.com', 'googleapis.com',
        'googleusercontent.com', 'googleblog.com', 'gstatic.com', 'withgoogle.com', 'withyoutube.com', 'goo.gle',
        'g.co', 'forms.gle', 'chrome.com', 'android.com', 'chromium.org', 'google.dev', 'web.dev', 'youtube-nocookie.com',
        'ytimg.com', 'googlevideo.com', 'blog.google', 'about.google', 'abc.xyz', 'google', 'googlecode.com', 'googlegroups.com', 'googlesource.com',
        'googlemashups.com', 'googlesyndication.com', 'googletagmanager.com', 'googletagservices.com', 'googletagservices-cn.com', 'googleadservices.com', 'google-analytics.com', 'googleapps.com', 'google-analytics-cn.com', 'googletagmanager-cn.com', 'googleadservices-cn.com', 'googlesyndication-cn.com', 'youtubekids.com', 'youtubeeducation.com'] },
    { id: 'microsoft', name: 'Microsoft', keys: ['microsoft', 'outlook', 'office365', 'onedrive', 'sharepoint'], generic: ['sharepoint'],
      domains: ['microsoft.com', 'microsoftonline.com', 'live.com', 'outlook.com', 'office.com', 'office365.com',
        'office.net', 'hotmail.com', 'msn.com', 'bing.com', 'azure.com', 'azureedge.net', 'windows.com', 'windows.net',
        'xbox.com', 'skype.com', 'sharepoint.com', 'onedrive.com', 'visualstudio.com', 'microsoft365.com', 'aka.ms',
        '1drv.ms', 'azurewebsites.net', 'microsoft', 'msft.net', 'microsoftstore.com', 'linkedin.com', 'microsoft.us', 'office365.us',
        'onmicrosoft.com', 'onmicrosoft.us', 'microsoft.net', 'microsoftazuread-sso.com', 'outlookmobile.com', 'mcas.ms', 'mcas-gov.us', 's-microsoft.com'] },
    { id: 'apple', name: 'Apple', keys: ['apple', 'icloud', 'appleid'], generic: ['apple'], startOnly: ['icloud'],
      domains: ['apple.com', 'icloud.com', 'me.com', 'mac.com', 'apple.news', 'apple.co', 'mzstatic.com',
        'cdn-apple.com', 'itunes.com', 'appleid.com', 'icloud-content.com', 'swift.org', 'apple', 'apple-cloudkit.com', 'apple-dns.net', 'icloud.com.cn', 'apple.com.cn'] },
    { id: 'paypal', name: 'PayPal', keys: ['paypal'],
      domains: ['paypal.com', 'paypal.de', 'paypal.co.uk', 'paypal.me', 'paypalobjects.com', 'paypal-community.com', 'paypal-corp.com', 'xoom.com', 'venmo.com'] },
    { id: 'amazon', name: 'Amazon', keys: ['amazon'], generic: ['amazon'], suffixes: AMAZON_SUFFIXES,
      domains: ['amazon.com', 'amzn.to', 'amzn.com', 'a.co', 'amazonaws.com', 'aws.com', 'media-amazon.com',
        'ssl-images-amazon.com', 'primevideo.com', 'amazon.jobs', 'aboutamazon.com', 'cloudfront.net', 'amazonpay.com',
        'audible.com', 'aws.dev', 'amazon.dev', 'awsstatic.com', 'aws', 'amazontrust.com', 'amazon-adsystem.com', 'amazonses.com', 'amazonvideo.com', 'amazonwebservices.com', 'amazonaws.com.cn', 'amazonaws.cn', 'awsapps.com', 'amazongames.com', 'amazonsilk.com', 'payments-amazon.com', 'amazonalexa.com', 'amazonmusic.com', 'amazonbusiness.com'] },
    { id: 'steam', name: 'Steam', keys: ['steam', 'steamcommunity', 'steampowered'], generic: ['steam'],
      domains: ['steampowered.com', 'steamcommunity.com', 'steamstatic.com', 'steamusercontent.com', 'steamgames.com',
        's.team', 'steam.tv', 'steamdeck.com', 'valvesoftware.com', 'steamcontent.com', 'steamserver.net', 'steamstat.us'] },
    { id: 'discord', name: 'Discord', keys: ['discord', 'discordapp'], generic: ['discord'],
      domains: ['discord.com', 'discord.gg', 'discordapp.com', 'discordapp.net', 'discord.media', 'discord.new',
        'discord.gift', 'discordstatus.com', 'discord.dev', 'discordmerch.com'] },
    { id: 'roblox', name: 'Roblox', keys: ['roblox'],
      domains: ['roblox.com', 'rbxcdn.com', 'rbx.com', 'robloxlabs.com', 'ro.blox.com', 'blox.com'] },
    { id: 'epic', name: 'Epic Games', keys: ['epicgames', 'fortnite'],
      domains: ['epicgames.com', 'epicgames.dev', 'fortnite.com', 'unrealengine.com', 'epicgamescdn.com', 'fortnite.gg'] },
    { id: 'github', name: 'GitHub', keys: ['github'],
      domains: ['github.com', 'githubusercontent.com', 'githubassets.com', 'github.blog', 'githubstatus.com', 'git.io',
        'github.dev', 'githubapp.com', 'githubcopilot.com', 'githubnext.com', 'npmjs.com', 'githubuniverse.com'] },
    { id: 'meta', name: 'Meta', keys: ['facebook', 'instagram', 'whatsapp', 'meta'], lookOnly: ['meta'],
      domains: ['facebook.com', 'fb.com', 'fb.me', 'fb.watch', 'fbcdn.net', 'instagram.com', 'cdninstagram.com',
        'ig.me', 'whatsapp.com', 'whatsapp.net', 'wa.me', 'messenger.com', 'm.me', 'meta.com', 'meta.ai',
        'threads.net', 'threads.com', 'oculus.com', 'facebook.net', 'facebookmail.com', 'metamail.com', 'instagr.am', 'fbsbx.com', 'atdmt.com', 'workplace.com', 'whatsappbusiness.com', 'facebookblueprint.com'] },
  ];

  /**
   * Other names scams like to use, after the counts in public phishing lists. Their address
   * lists are not complete, so an unknown address with the name in it weighs less than for the
   * brands above, and the name with a plain country ending ("dhl.fr") is never held against it.
   *   Name | addresses it uses | how it appears in addresses (default: the name itself) | flag
   * "word" is also an ordinary word or very short: in an address it counts only next to a bait
   * word. "name" is that, and as the sender of an email it needs more than the bare name.
   */
  const COMPANIES = `
    Netflix | netflix.com netflix.net nflxso.net nflxvideo.net nflxext.com nflximg.com nflximg.net netflixstudios.com netflix.shop
    DHL | dhl.com dhl.de dhlecs.com dhlecommerce.nl dhlglobalmail.com dpdhl.com dhlparcel.nl mydhli.com dhlexpress.nl
    FedEx | fedex.com fedexfreight.com
    UPS | ups.com | | word
    USPS | usps.com usps.gov govdelivery.com
    Royal Mail | royalmail.com
    Evri | evri.com
    DPD | dpd.com dpdgroup.com dpdlocal.co.uk dpdgroup.co.uk
    DocuSign | docusign.com docusign.net docusign.mil
    Dropbox | dropbox.com dropboxmail.com getdropbox.com dropboxusercontent.com dropboxapi.com dropboxstatic.com dropbox-dns.com dropbox.tech
    Adobe | adobe.com adobesign.com adobe.io adobe.net adobelogin.com adobedtm.com adobeconnect.com adobe-identity.com
    WeTransfer | wetransfer.com wetransfer.net we.tl
    Zoom | zoom.us zoom.com zoomgov.com zoomdev.us | | name
    Spotify | spotify.com spotify.dev spotify.net spotify.link spotify.design spotifycdn.com byspotify.com tospotify.com spotifyforbrands.com
    eBay | ebay.com ebayimg.com ebaystatic.com ebaycdn.net ebay-us.com ebaydesc.com ebayinc.com | ebay
    TikTok | tiktok.com tiktokv.com tiktokcdn.com tiktokw.us tiktokv.us tiktokv.eu tiktokshop.com tiktokglobalshop.com
    Snapchat | snapchat.com snap.com
    Telegram | telegram.org telegram.me telegram.dog telegram.com t.me telesco.pe telegra.ph | | word
    Twitter | twitter.com x.com t.co ads-twitter.com
    LinkedIn | linkedin.com licdn.com lnkd.in linkedin.cn
    Airbnb | airbnb.com airbnb.net
    Booking.com | booking.com bstatic.com | booking | word
    Walmart | walmart.com walmartimages.com wal-mart.com walmart.ca
    Coinbase | coinbase.com coinbase-corp.com
    Binance | binance.com binance.us binance.org binance.vision binance.cloud binance.info binance.me
    MetaMask | metamask.io metamask.com
    Trust Wallet | trustwallet.com
    Ledger | ledger.com | ledger ledgerlive ledgerwallet | name
    Trezor | trezor.io
    Kraken | kraken.com | | name
    KuCoin | kucoin.com
    OpenSea | opensea.io
    Uniswap | uniswap.org
    WalletConnect | walletconnect.com walletconnect.org walletconnect.network reown.com
    Blockchain.com | blockchain.com blockchain.info | blockchain | word
    Exodus | exodus.com exodus.io | | name
    Phantom | phantom.app phantom.com | | name
    Revolut | revolut.com revolut.me
    Klarna | klarna.com klarna.net klarnacdn.net klarna.app
    Wise | wise.com transferwise.com | | name
    Stripe | stripe.com stripe.network | | name
    Square | squareup.com square.com squarecdn.com | squareup | name
    Cash App | cash.app cashappapi.com | cashapp
    Zelle | zellepay.com zelle.com
    Western Union | westernunion.com wu.com
    MoneyGram | moneygram.com
    Chase | chase.com jpmorgan.com jpmorganchase.com | chase chasebank chaseonline | name
    Wells Fargo | wellsfargo.com wf.com wellsfargomedia.com wellsfargoadvisors.com wellsfargorewards.com
    Bank of America | bankofamerica.com bofa.com bac.com
    Citibank | citi.com citibank.com citibankonline.com citigroup.com
    Capital One | capitalone.com capitaloneshopping.com capitaloneoffers.com capitalone.ca capitalone.co.uk capitalonebank.com
    U.S. Bank | usbank.com | usbank
    PNC Bank | pnc.com pncbank.com | pncbank
    Truist | truist.com truist.mobi
    USAA | usaa.com
    Navy Federal | navyfederal.org
    American Express | americanexpress.com aexp.com amex.com aexp-static.com | americanexpress amex
    Mastercard | mastercard.com mastercard.us
    Visa | visa.com visaeurope.com visa.co.uk | - | name
    HSBC | hsbc.com hsbcnet.com hsbc.co.uk hsbcgroup.com
    Barclays | barclays.co.uk barclays.com barclaysus.com barclaycard.co.uk barclays.mobi
    Lloyds Bank | lloydsbank.com lloydsbank.co.uk lloydsbankinggroup.com lloydsbanking.com lloyds.com | lloydsbank lloyds
    NatWest | natwest.com natwestgroup.com natwestinternational.com
    Halifax | halifax.co.uk halifax-online.co.uk | | name
    Monzo | monzo.com
    Santander | santander.com santander.co.uk santanderbank.com santander.com.br gruposantander.es gruposantander.com bancosantander.es
    Scotiabank | scotiabank.com scotiabankchile.cl
    RBC | rbc.com rbcroyalbank.com rbcwealthmanagement.com | rbcroyalbank
    Interac | interac.ca interac.com
    ING | ing.com ing.nl ing.de | | word
    Crédit Agricole | credit-agricole.fr credit-agricole.com | creditagricole
    Société Générale | societegenerale.com societegenerale.fr | societegenerale
    BNP Paribas | bnpparibas.com bnpparibas.fr bnpparibas.net mabanque.bnpparibas | bnpparibas
    La Banque Postale | labanquepostale.fr
    Intesa Sanpaolo | intesasanpaolo.com
    Poste Italiane | poste.it posteitaliane.it
    Sparkasse | sparkasse.de sparkasse.at
    Commerzbank | commerzbank.de commerzbank.com
    Itaú | itau.com.br itau.com itau.cl itaupersonnalite.com.br | itau
    Bradesco | bradesco.com.br bradesco.com bradescopj.com.br bradescoprime.com.br bradescoseguros.com.br bradescosaude.com.br bradescofinanciamentos.com.br bradescocelular.com.br
    Caixa | caixa.gov.br caixabank.es caixabank.com lacaixa.es | caixa | word
    Nubank | nubank.com.br nubank.world
    Mercado Livre | mercadolivre.com.br mercadolivre.com mercadolibre.com | mercadolivre mercadolibre
    CommBank | commbank.com.au | commbank netbank
    Westpac | westpac.com.au westpac.co.nz
    Telstra | telstra.com telstra.com.au telstra.net telstraglobal.net
    Optus | optus.com.au optusnet.com.au optus.net optus.net.au
    SMBC | smbc.co.jp smbc-card.com smbcnikko.co.jp smbcgroup.com smbctb.co.jp smbc-comics.com
    Rakuten | rakuten.com rakuten.co.jp rakuten.ne.jp rakuten.net rakuten.tv rakuten-sec.co.jp rakuten-bank.co.jp rakuten-card.co.jp rakuten-static.com rakutenadvertising.com rakutenadvertising.io
    Docomo | docomo.ne.jp nttdocomo.co.jp nttdocomo.com docomo.biz nttdocomo-ssw.com
    Allegro | allegro.pl allegro.com allegrolokalnie.pl allegroimg.com allegrostatic.com allegrovid.com
    OLX | olx.com olxcdn.com olx-st.com olx.org
    Vinted | vinted.com vinted.net vintedapp.com vintedgo.com
    Shopee | shopee.com shopee.io shopeemobile.com shopeepay.com.br
    Lazada | lazada.com
    AliExpress | aliexpress.com aliexpress.us aliexpress.ru
    Costco | costco.com costcotravel.com costco-static.com costcobusinessdelivery.com
    Best Buy | bestbuy.com bestbuy.ca | bestbuy
    Temu | temu.com temu.to
    Shopify | shopify.com myshopify.com shopifycdn.com shopifypreview.com shopify.dev shop.app
    Etsy | etsy.com etsystatic.com
    AT&T | att.com att.net myatt.net | | word
    Verizon | verizon.com verizonwireless.com verizon.net verizonbusiness.com verizonenterprise.com vzw.com
    T-Mobile | t-mobile.com tmobile.com t-mobile.pl t-mobile.de | tmobile
    Xfinity | xfinity.com comcast.net comcast.com xfinityhome.com xfinitymobile.com | xfinity comcast
    Vodafone | vodafone.com vodafone.co.uk vodafone.de vodafone.it vodafone.es vodafone-ip.de vodafoneidea.com
    Yahoo | yahoo.com yahoo.net yahoo.co.jp yahooapis.com yahooapis.jp yahoodns.net yahoofinance.com yahooinc.com
    AOL | aol.com aolcdn.com | | word
    Disney+ | disneyplus.com disney-plus.net disney.com bamgrid.com | disneyplus
    PlayStation | playstation.com playstation.net playstationemail.com playstation-cloud.com sonyentertainmentnetwork.com
    Nintendo | nintendo.com nintendo.net nintendo.co.jp nintendo-europe.com nintendowifi.net
    Minecraft | minecraft.net minecraftservices.com minecraft-services.net mojang.com minecraft.wiki
    Blizzard | blizzard.com battle.net blizzard.cn | battlenet
    Riot Games | riotgames.com leagueoflegends.com playvalorant.com | riotgames
    Garena | garena.com garenanow.com
    RuneScape | runescape.com jagex.com runescape.wiki
    Twitch | twitch.tv twitch.com twitchcdn.net ext-twitch.tv ttvnw.net jtvnw.net
    OnlyFans | onlyfans.com
    OpenAI | openai.com chatgpt.com oaistatic.com oaiusercontent.com | openai chatgpt
    AnyDesk | anydesk.com
    TeamViewer | teamviewer.com teamviewer.cn
    McAfee | mcafee.com mcafee.net mcafeemobilesecurity.com mcafeesecure.com
    Norton | norton.com nortoncdn.com nortonlifelock.com gendigital.com | norton nortonantivirus nortonlifelock | name
    Geek Squad | geeksquad.com bestbuy.com
    QuickBooks | quickbooks.com intuit.com intuitcdn.net | quickbooks turbotax
    GoDaddy | godaddy.com godaddysites.com godaddywp.com secureserver.net
    Cloudflare | cloudflare.com cloudflare.net cloudflareinsights.com cloudflare-dns.com cloudflarestorage.com cloudflaressl.com cloudflarestream.com cloudflare-quic.com cloudflareclient.com
    Kleinanzeigen | kleinanzeigen.de ebay-kleinanzeigen.de
    IRS | irs.gov id.me govdelivery.com | irsgov | word
    HMRC | hmrc.gov.uk gov.uk govdelivery.com | hmrc
    Social Security | ssa.gov govdelivery.com | | word
    E-ZPass | e-zpassny.com e-zpassiag.com ezpassnj.com ezpassva.com e-zpass.com | ezpass
    Medicare | medicare.gov cms.gov govdelivery.com | | word
  `.trim().split('\n').map((line) => {
    const [name, domains, keys, word] = line.split('|').map((part) => part.trim());
    return { name, domains: domains.split(' '), word: Boolean(word), ambiguous: word === 'name',
      keys: keys === '-' ? [] : keys ? keys.split(' ') : [name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '')] };
  });

  // Official hosts where *anyone* can publish. The brand is real; the content
  // is not vetted by it, so these never get the "Trusted Brand" tag.
  const USER_CONTENT_HOSTS = [
    'sites.google.com', 'docs.google.com', 'drive.google.com', 'script.google.com', 'forms.gle',
    'storage.googleapis.com', 'firebasestorage.googleapis.com', 'googleusercontent.com',
    'blob.core.windows.net', 'web.core.windows.net', 'azurewebsites.net', 'azureedge.net', 'sharepoint.com',
    'onedrive.live.com', '1drv.ms', 'forms.office.com',
    'amazonaws.com', 'cloudfront.net',
    'cdn.discordapp.com', 'media.discordapp.net',
    'githubusercontent.com', 'gist.github.com',
  ];
  // Trusted pages, but their *downloads* are uploaded by users.
  const USER_DOWNLOAD_HOSTS = ['github.com', ...USER_CONTENT_HOSTS];

  // Ordinary words one edit away from a brand name. Not lookalikes.
  const REAL_WORDS = new Set(
    ('team teams stream streams steamy stem steal steed seam steams ample apples applet apply appel dapple grapple ' +
     'goggle goggles googled gaggle discords discard discards discus discordant concord outlooks outlook outlook ' +
     'gitlab amazing amazons amazonia meat beta mate metal metro metre merta mega roblo fortnight fortnights paypay openal mobile minecart mindcraft interact revolt ' +
     'snapple steak stead smail mail email amail ymail hmail cloud icloudy').split(' ')
  );

  // Words phishing hostnames lean on. Meaningless alone, telling next to a brand.
  const BAIT_WORDS = [
    'login', 'logon', 'signin', 'verify', 'verification', 'secure', 'security', 'account', 'accounts', 'update',
    'confirm', 'unlock', 'suspended', 'billing', 'wallet', 'support', 'helpdesk', 'recover', 'recovery', 'gift',
    'gifts', 'giftcard', 'free', 'bonus', 'reward', 'rewards', 'claim', 'nitro', 'robux', 'vbucks', 'skins', 'trade',
    'airdrop', 'giveaway', 'prize', 'password', 'auth', 'refund', 'invoice', 'com', 'https',
    'webscr', 'authenticate', 'authorize', 'validate', 'validation', 'confirmation', 'activate', 'reactivate', 'restore', 'suspension',
    'locked', 'limited', 'alert', 'alerts', 'notice', 'signon', 'webmail', 'mailbox', 'delivery', 'redelivery', 'parcel', 'package', 'tracking',
    'customs', 'payment', 'payments', 'pay', 'banking', 'customer', 'client', 'service', 'services', 'helpcenter', 'portal', 'online', 'id',
    'promo', 'offer', 'fee', 'fees', 'toll', 'fine', 'track', 'help', 'redeem', 'cashback', 'voucher', 'unpaid', 'overdue', 'cancel',
  ];
  // The ones that ask for a password. Enough to be odd on a page anybody can open for free.
  const LOGIN_WORDS = new Set(('login logon signin signon verify verification confirm confirmation validate validation secure security account accounts unlock ' +
    'suspended suspension billing wallet recover recovery password auth authenticate authorize webscr webmail mailbox reactivate locked helpdesk').split(' '));

  // ───────────────────────────── Other lists ──────────────────────────

  const SHORTENERS = new Set(
    ('bit.ly tinyurl.com t.co goo.gl ow.ly is.gd v.gd buff.ly cutt.ly rebrand.ly shorturl.at rb.gy t.ly tiny.cc ' +
     'bl.ink s.id soo.gd lnkd.in dlvr.it trib.al shorte.st adf.ly ouo.io clck.ru u.to x.gd urlz.fr tny.im short.gy ' +
     'bit.do mcaf.ee snip.ly shorturl.com tinu.be qr.net j.mp po.st cli.gs surl.li').split(' ')
  );
  // A platform's own shortener on that platform is expected and unavoidable.
  const SHORTENER_HOME = { 't.co': ['x.com', 'twitter.com'], 'lnkd.in': ['linkedin.com'] };

  // Two tiers, from what public abuse reports have repeatedly singled out.
  // Most sites on these endings are honest, which is why the mild tier alone
  // can never raise a warning.
  // First tier: endings that are almost only seen in phishing lists. Second: clearly more often.
  const TLD_HIGH_ABUSE = new Set('tk ml ga cf gq top icu cyou buzz monster cfd sbs bond bar zip mov rest quest gdn hair makeup autos boats lol'.split(' '));
  const TLD_MORE_ABUSE = new Set('click work pw vip club country stream download racing loan win bid men party review kim cam ci su'.split(' '));
  const TLD_MILD_ABUSE = new Set('xyz online site store live info shop link cc ws fun space website host press life'.split(' '));

  // Extension -> [points, description]
  const RISKY_EXTENSIONS = {
    exe: [45, 'a Windows program'], msi: [45, 'a Windows installer'], scr: [55, 'a screensaver file, which is a program'],
    bat: [55, 'a Windows batch script'], cmd: [55, 'a Windows command script'], ps1: [55, 'a PowerShell script'],
    vbs: [55, 'a VBScript file'], vbe: [55, 'an encoded VBScript file'], jse: [55, 'an encoded script file'],
    wsf: [55, 'a Windows script file'], hta: [55, 'an HTML application, which runs as a program'],
    lnk: [55, 'a Windows shortcut'], pif: [55, 'a legacy program file'], reg: [45, 'a registry change file'],
    jar: [40, 'a Java program'], apk: [40, 'an Android app package'], msix: [40, 'a Windows app package'],
    appx: [40, 'a Windows app package'], iso: [35, 'a disk image'], img: [35, 'a disk image'],
    vhd: [40, 'a virtual disk'], dmg: [35, 'a macOS disk image'], pkg: [35, 'a macOS installer'],
    zip: [30, 'an archive that can contain anything'], rar: [30, 'an archive that can contain anything'],
    '7z': [30, 'an archive that can contain anything'],
  };
  const ARCHIVES = new Set(['zip', 'rar', '7z']);
  const DECOY_EXTENSIONS = new Set('pdf doc docx xls xlsx ppt pptx txt rtf csv jpg jpeg png gif webp mp3 mp4 avi mkv html htm'.split(' '));

  // Must stay identical to rule 1 in rules/privacy_rules.json (unit-tested).
  // Used here only to *label* parameters in the Inspect view.
  const TRACKING_PARAMS = [
    'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id', 'utm_name', 'utm_reader',
    'utm_brand', 'utm_social', 'utm_social-type', 'utm_cid', 'utm_referrer', 'utm_pubreferrer', 'utm_swu',
    'utm_viz_id', 'utm_source_platform', 'utm_creative', 'utm_creative_format', 'utm_marketing_tactic',
    'utm_campaignid', 'utm_adgroup', 'utm_keyword', 'utm_place', 'utm_user', 'utm_userid', 'utm_channel',
    'fbclid', 'gclid', 'gclsrc', 'dclid', 'gbraid', 'wbraid', 'srsltid', 'msclkid', 'yclid', 'ysclid', 'ttclid',
    'twclid', 'li_fat_id', 'epik', 'ScCid', 'irclickid', 'igshid', 'igsh', 'mc_cid', 'mc_eid', '_hsenc', '_hsmi',
    '__hssc', '__hstc', '__hsfp', 'hsCtaTracking', 'vero_id', 'vero_conv', 'oly_enc_id', 'oly_anon_id', '__s',
    'rb_clickid', 's_cid', 'wickedid', 'ml_subscriber', 'ml_subscriber_hash', '_openstat', 'guce_referrer',
    'guce_referrer_sig', 'at_medium', 'at_campaign', 'ga_source', 'ga_medium', 'ga_campaign', 'ga_content', 'ga_term',
  ];

  // Link wrappers that carry the real destination in a parameter. Scoring the
  // wrapper would let "google.com/url?q=<phish>" inherit Google's reputation.
  const WRAPPERS = [
    { host: /(^|\.)google\.[a-z.]+$/, path: /^\/(url|imgres)$/, params: ['q', 'url', 'imgurl'] },
    { host: /^(l|lm)\.(facebook|instagram|messenger)\.com$/, path: /^\/(l\.php)?$/, params: ['u'] },
    { host: /^(www\.)?youtube\.com$/, path: /^\/redirect$/, params: ['q'] },
    { host: /^out\.reddit\.com$/, path: /^\//, params: ['url'] },
    { host: /^(www\.)?duckduckgo\.com$/, path: /^\/l\/$/, params: ['uddg'] },
    { host: /^(www\.)?bing\.com$/, path: /^\/ck\/a$/, params: ['u'], decode: 'bing' },
    { host: /\.safelinks\.protection\.outlook\.com$/, path: /^\//, params: ['url'] },
    { host: /^(www\.)?linkedin\.com$/, path: /^\/(safety\/go|redir\/redirect)/, params: ['url'] },
    { host: /^steamcommunity\.com$/, path: /^\/linkfilter/, params: ['u', 'url'] },
    { host: /^slack-redir\.net$/, path: /^\/link$/, params: ['url'] },
  ];

  // ─────────────────────────── Domain helpers ─────────────────────────

  // The full Public Suffix List is ~250 KB. This compact rule set covers the
  // common shapes; docs/LIMITATIONS.md states the trade-off.
  const SECOND_LEVEL = new Set('co com net org gov edu ac mil gob gouv nom ltd plc sch or ne go'.split(' '));
  const EXTRA_SUFFIXES = new Set(('me.uk id.au asn.au gen.tr web.tr web.za in.net co.com uk.com us.com eu.com de.com com.de com.se co.nl co.no gb.net uk.net se.net jpn.com cn.com ru.com ' +
    'sa.com za.com br.com it.com gr.com hu.com no.com kr.com qc.com mex.com eu.org').split(' '));
  // Free-hosting suffixes: every subdomain belongs to a different stranger.
  const HOSTING_SUFFIXES = new Set(
    ('github.io gitlab.io pages.dev workers.dev netlify.app vercel.app web.app firebaseapp.com herokuapp.com ' +
     'onrender.com surge.sh glitch.me repl.co replit.app blogspot.com wordpress.com weebly.com wixsite.com ' +
     'webflow.io framer.app framer.website carrd.co square.site myshopify.com 000webhostapp.com ngrok.io ngrok.app ' +
     'ngrok-free.app trycloudflare.com r2.dev fly.dev deno.dev azurewebsites.net notion.site godaddysites.com ' +
     'tumblr.com neocities.org appspot.com weeblysite.com webwave.dev yolasite.com pantheonsite.io plesk.page cprapid.com byethost.com hyperphp.com ' +
     'webnode.com webnode.page jimdofree.com jimdosite.com wixstudio.com editorx.io mystrikingly.com strikingly.com start.page site123.me ucoz.net ' +
     'cloudaccess.host filesusr.com w3s.link dweb.link ipfs.io cf-ipfs.com translate.goog replit.dev lovable.app bolt.host hostingersite.com ' +
     'bravesites.com zapier.app softr.app bubbleapps.io streamlit.app gitbook.io teachable.com webcindario.com altervista.org infinityfreeapp.com ' +
     'rf.gd great-site.net epizy.com blogspot.de blogspot.fr blogspot.in ne.pw co.vu ' +
     'duckdns.org ddns.net ddns.name crabdance.com strangled.net servebeer.com 3utilities.com wikaba.com dnset.com hopto.org zapto.org sytes.net myftp.org ' +
     'myftp.biz serveftp.com servehttp.com redirectme.net myvnc.com mooo.com chickenkiller.com ignorelist.com no-ip.org no-ip.biz no-ip.info dynu.net ' +
     'freeddns.org gotdns.ch viewdns.net onthewifi.com loseyourip.com dns.army my-router.de accesscam.org').split(' ')
  );
  // Names for a computer at someone's home. Handy for the owner, a throwaway for everyone else.
  const HOME_SERVERS = new Set(('duckdns.org ddns.net ddns.name crabdance.com strangled.net servebeer.com 3utilities.com wikaba.com dnset.com hopto.org zapto.org sytes.net ' +
    'myftp.org myftp.biz serveftp.com servehttp.com redirectme.net myvnc.com mooo.com chickenkiller.com ignorelist.com no-ip.org no-ip.biz no-ip.info dynu.net freeddns.org ' +
    'gotdns.ch viewdns.net onthewifi.com loseyourip.com dns.army my-router.de accesscam.org ne.pw co.vu').split(' '));
  // Free hosting that is rare among popular sites and very common in phishing lists; the second
  // list is a real mix of both. What is on neither is mostly honest small sites.
  const FREE_HOSTS_ABUSED = new Set(('web.app firebaseapp.com repl.co weeblysite.com webwave.dev 000webhostapp.com plesk.page cprapid.com byethost.com hyperphp.com w3s.link dweb.link ipfs.io cf-ipfs.com ' +
    'webcindario.com infinityfreeapp.com rf.gd great-site.net epizy.com filesusr.com').split(' '));
  const FREE_HOSTS_MIXED = new Set('workers.dev pages.dev r2.dev weebly.com godaddysites.com yolasite.com pantheonsite.io square.site glitch.me trycloudflare.com ngrok.io ngrok-free.app start.page'.split(' '));
  // Delivery networks whose own names start with the customer's: "apple.com.edgesuite.net".
  const DELIVERY_NETWORKS = new Set(('edgesuite.net edgekey.net akadns.net akamaized.net akamaihd.net akamaitech.net akamaiedge.net akamai.net aaplimg.com azurefd.net trafficmanager.net msedge.net ' +
    'spov-msedge.net fastly.net fastlylb.net cloudflare.net cdn77.org llnwd.net lldns.net b-cdn.net kunlunca.com kunluncan.com alikunlun.com cdngslb.com tcdn.qq.com qaxwzws.com wscdns.com ' +
    'online-metrix.net myhuaweicloud.com a2z.com hicloudcam.com ezviz7.com 3gppnetwork.org in-addr.arpa ip6.arpa').split(' '));

  const isIPv4 = (host) => /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
  const isIPv6 = (host) => host.startsWith('[');

  /** Loopback, LAN and intranet names: router pages and dev servers. */
  function isPrivateHost(host) {
    if (isIPv4(host)) {
      const [a, b] = host.split('.').map(Number);
      return a === 10 || a === 127 || a === 0 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254);
    }
    if (isIPv6(host)) return /^\[(::1\]|f[cd]|fe[89ab])/i.test(host);
    return !host.includes('.') || /\.(localhost|local|lan|internal|home\.arpa)$/.test(host);
  }

  /** Splits a hostname into { registrable, suffix, label, subdomain, hosting }. */
  function splitHost(host) {
    host = host.replace(/\.$/, '');
    if (isIPv4(host) || isIPv6(host)) return { registrable: host, suffix: '', label: host, subdomain: '', hosting: false };
    const parts = host.split('.');
    if (parts.length < 2) return { registrable: host, suffix: '', label: host, subdomain: '', hosting: false };

    let suffixLength = 1;
    let hosting = false;
    const lastTwo = parts.slice(-2).join('.');
    if (parts.length >= 3) {
      if (HOSTING_SUFFIXES.has(lastTwo)) { suffixLength = 2; hosting = true; }
      else if (EXTRA_SUFFIXES.has(lastTwo)) suffixLength = 2;
      else if (parts.at(-1).length === 2 && SECOND_LEVEL.has(parts.at(-2))) suffixLength = 2;
    }
    const cut = parts.length - suffixLength - 1;
    return {
      registrable: parts.slice(cut).join('.'),
      suffix: parts.slice(cut + 1).join('.'),
      label: parts[cut],
      subdomain: parts.slice(0, cut).join('.'),
      hosting,
    };
  }

  const registrableDomain = (host) => splitHost(host).registrable;

  /** True when `host` equals `domain` or is a subdomain of it. */
  const hostMatches = (host, domain) => host === domain || host.endsWith('.' + domain);

  /** Finds the most specific entry of `domains` (Set, Map or Array) covering `host`. */
  function findDomain(host, domains) {
    if (!domains) return null;
    const has = Array.isArray(domains) ? (d) => domains.includes(d) : (d) => domains.has(d);
    for (let h = host; h; h = h.includes('.') ? h.slice(h.indexOf('.') + 1) : '') if (has(h)) return h;
    return null;
  }

  /**
   * Turns user input ("https://WWW.Example.com/x", "*.example.com") into a bare
   * ASCII hostname, or null when it is not one. All stored lists go through this.
   */
  function normalizeDomain(input) {
    if (typeof input !== 'string') return null;
    let text = input.trim().toLowerCase().replace(/^\*\./, '');
    if (!text || text.length > 2048 || /\s/.test(text)) return null;
    if (!/^[a-z][a-z0-9+.-]*:\/\//.test(text)) text = 'http://' + text;
    try {
      const url = new URL(text);
      if (!/^https?:$/.test(url.protocol)) return null;
      const host = url.hostname.replace(/^www\./, '').replace(/\.$/, '');
      // The result is used as an object key, so refuse the one name that is unsafe there.
      return host && host.length <= 253 && host !== '__proto__' ? host : null;
    } catch {
      return null;
    }
  }

  // ───────────────────── Punycode, confusables, distance ──────────────

  /** RFC 3492 decoder for one label (without the xn-- prefix). */
  function decodePunycode(input) {
    const base = 36, tMin = 1, tMax = 26, skew = 38, damp = 700;
    let n = 128, i = 0, bias = 72;
    const dash = input.lastIndexOf('-');
    const output = dash > 0 ? [...input.slice(0, dash)].map((c) => c.codePointAt(0)) : [];
    let pos = dash > 0 ? dash + 1 : 0;
    while (pos < input.length) {
      const start = i;
      for (let w = 1, k = base; ; k += base) {
        if (pos >= input.length) throw new RangeError('truncated punycode');
        const c = input.charCodeAt(pos++);
        const digit = c >= 48 && c <= 57 ? c - 22 : c >= 97 && c <= 122 ? c - 97 : c >= 65 && c <= 90 ? c - 65 : base;
        if (digit >= base) throw new RangeError('bad punycode digit');
        i += digit * w;
        const t = k <= bias ? tMin : k >= bias + tMax ? tMax : k - bias;
        if (digit < t) break;
        w *= base - t;
      }
      const size = output.length + 1;
      let delta = start === 0 ? Math.floor(i / damp) : Math.floor((i - start) / 2);
      delta += Math.floor(delta / size);
      let k = 0;
      for (; delta > ((base - tMin) * tMax) / 2; k += base) delta = Math.floor(delta / (base - tMin));
      bias = k + Math.floor(((base - tMin + 1) * delta) / (delta + skew));
      n += Math.floor(i / size);
      i %= size;
      output.splice(i++, 0, n);
    }
    return String.fromCodePoint(...output);
  }

  function toUnicodeHost(host) {
    return host.split('.').map((label) => {
      if (!label.startsWith('xn--')) return label;
      try { return decodePunycode(label.slice(4)); } catch { return label; }
    }).join('.');
  }

  // Non-Latin (and odd Latin) letters that look like an ASCII letter.
  const CONFUSABLES = new Map(Object.entries({
    а: 'a', ɑ: 'a', α: 'a', в: 'b', ь: 'b', β: 'b', с: 'c', ϲ: 'c', ԁ: 'd', ɗ: 'd', е: 'e', ҽ: 'e', є: 'e', ε: 'e',
    ƒ: 'f', ɡ: 'g', ց: 'g', һ: 'h', հ: 'h', н: 'h', і: 'i', ı: 'i', ι: 'i', ї: 'i', ј: 'j', к: 'k', κ: 'k', ӏ: 'l',
    ⅼ: 'l', ł: 'l', м: 'm', ո: 'n', η: 'n', п: 'n', о: 'o', ο: 'o', օ: 'o', σ: 'o', ø: 'o', р: 'p', ρ: 'p', ԛ: 'q',
    г: 'r', ѕ: 's', ʂ: 's', т: 't', τ: 't', ц: 'u', υ: 'u', ս: 'u', ѵ: 'v', ν: 'v', ѡ: 'w', ω: 'w', ԝ: 'w', х: 'x',
    χ: 'x', у: 'y', ү: 'y', γ: 'y', ʏ: 'y', ᴢ: 'z', đ: 'd',
  }));

  const foldConfusables = (text) =>
    [...text.toLowerCase()].map((c) => CONFUSABLES.get(c) ?? c).join('').normalize('NFKD').replace(/\p{M}/gu, '');

  /** Undoes letters swapped to dodge filters ("раypal", "ａｃｃｏｕｎｔ"); words fully in another alphabet stay as they are. */
  const foldLookalikes = (text) => String(text).normalize('NFKC')
    .replace(/[\p{L}\p{M}]+/gu, (word) => (/[a-z]/i.test(word) && /[^\x00-\x7f]/.test(word) ? foldConfusables(word) : word));

  /** Collapses characters people misread (0/o, 1/l/i, rn/m, vv/w) to one form. */
  const skeleton = (text) =>
    foldConfusables(text)
      .replace(/rn/g, 'm').replace(/vv/g, 'w')
      .replace(/0/g, 'o').replace(/[1i|]/g, 'l').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/7/g, 't');

  /** Optimal-string-alignment distance (insert, delete, replace, swap neighbours). */
  function editDistance(a, b) {
    if (a === b) return 0;
    let before = [], prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const row = [i];
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
      }
      before = prev;
      prev = row;
    }
    return prev[b.length];
  }

  const SCRIPTS = { Latin: /\p{Script=Latin}/u, Cyrillic: /\p{Script=Cyrillic}/u, Greek: /\p{Script=Greek}/u, Armenian: /\p{Script=Armenian}/u };
  const scriptsIn = (text) => Object.keys(SCRIPTS).filter((name) => SCRIPTS[name].test(text));

  // ───────────────────────────── Brand checks ─────────────────────────

  const keyOf = (brand, key, company) => ({
    brand, key, skeleton: skeleton(key), company, word: company && brand.word,
    generic: brand.generic?.includes(key) ?? false,
    startOnly: brand.startOnly?.includes(key) ?? false,
    lookOnly: brand.lookOnly?.includes(key) ?? false,
  });
  const BRAND_KEYS = [
    ...BRANDS.flatMap((brand) => brand.keys.map((key) => keyOf(brand, key, false))),
    ...COMPANIES.flatMap((company) => company.keys.map((key) => keyOf(company, key, true))),
  ];

  const KNOWN_KEYS = new Set(BRAND_KEYS.map(({ key }) => key));

  /** Returns the brand that owns `host`, or null. */
  function officialBrand(host) {
    const { registrable, label, suffix } = splitHost(host);
    return BRANDS.find((brand) =>
      brand.domains.some((domain) => hostMatches(host, domain) || registrable === domain) ||
      (brand.suffixes?.has(suffix) && label === brand.keys[0])) ?? null;
  }
  const officialCompany = (host) => COMPANIES.find((company) => company.domains.some((domain) => hostMatches(host, domain))) ?? null;

  /** "dhl.fr": the bare name with a country ending. Possibly real, only not on the list. */
  function countryForm(names, host) {
    const { label, suffix, hosting } = splitHost(host);
    return !hosting && names.includes(label) && /^(?:(?:co|com)\.)?[a-z]{2}$/.test(suffix) && !['tk', 'ml', 'ga', 'cf', 'gq', 'cc', 'ws', 'pw', 'su', 'ci', 'co'].includes(suffix);
  }

  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  const CARRIERS = /cdn|dns|akam|edge|cache|proxy/; // technical names that carry other sites' names

  /** Alarm words in part of a hostname, also when glued on ("secure2login"). */
  function baitIn(text) {
    const tokens = text.replace(/0/g, 'o').replace(/3/g, 'e').replace(/1/g, 'i').split(/[^a-z]+/);
    const all = [...new Set([...text.split(/[^a-z]+/), ...tokens])].filter(Boolean);
    const found = BAIT_WORDS.filter((word) => word.length > 3 && word !== 'https' && (all.includes(word) || (word.length >= 6 && LOGIN_WORDS.has(word) && all.some((token) => token.startsWith(word) || token.endsWith(word)))));
    return found.filter((word) => !found.some((longer) => longer !== word && longer.includes(word))); // not both "recover" and "recovery"
  }

  /** Costs next to nothing, so it can be thrown away after a week. */
  function isCheap(host) {
    const tld = host.split('.').pop();
    return splitHost(host).hosting || TLD_HIGH_ABUSE.has(tld) || TLD_MORE_ABUSE.has(tld) || TLD_MILD_ABUSE.has(tld);
  }

  /** "frnvxkzbrn": long runs without a vowel, or almost no vowels at all. */
  function looksRandom(label) {
    if (label.startsWith('xn--') || label.length < 6) return false;
    return label.split(/[-_\d]+/).some((part) => part.length >= 6 && (/[bcdfghjklmnpqrstvwxz]{6}/.test(part) || (part.match(/[aeiouy]/g)?.length ?? 0) / part.length < 0.16))
      || (label.length >= 20 && (label.match(/\d/g)?.length ?? 0) >= 5)
      || (/^[a-z0-9]{8,}$/.test(label) && (label.match(/[a-z]\d|\d[a-z]/g)?.length ?? 0) >= 4);
  }

  /** Strongest impersonation signal for a host that is not official, or null. */
  function brandSignal(host) {
    const parts = splitHost(host);
    const labels = [parts.label, ...parts.subdomain.split('.').filter(Boolean)];
    if (DELIVERY_NETWORKS.has(parts.registrable)) return null;
    const ownCompany = officialCompany(host);
    if (ownCompany) return null;
    const real = (key) => key.brand.domains.find((d) => d.startsWith(key.key + '.')) ?? key.brand.domains[0];
    const found = [];
    const add = (points, id, key, title, detail) => found.push({ points, id, title, detail, brand: key.brand, key });

    // 1. A complete official domain used as a prefix: paypal.com.evil.example
    for (const brand of [...BRANDS, ...COMPANIES]) {
      const hit = brand.domains.find((d) => d.length > 5 && d.includes('.') && ('.' + parts.subdomain + '.').includes('.' + d + '.'));
      if (hit) add(75, 'brand-domain-in-subdomain', { brand, key: '' }, `Pretends to be ${hit}`,
        `The address starts with “${hit}”, but it belongs to ${parts.registrable}. Only the end of a hostname shows who owns it.`);
    }

    labels.forEach((rawLabel, index) => {
      const isMain = index === 0;
      const isIdn = rawLabel.startsWith('xn--');
      const label = isIdn ? toUnicodeHost(rawLabel) : rawLabel;
      const joined = label.replace(/[-_]/g, '');
      const tokens = [...new Set([joined, ...label.split(/[-_]/)])].filter(Boolean);

      for (const key of BRAND_KEYS) {
        for (const token of tokens) {
          if (token === key.key) continue;
          if (key.word) continue;
          const comparable = key.lookOnly || key.key.length < 5 ? token === joined && token.length >= 4 : true; // short names: whole label only
          // 2. Same shape, different characters: paypa1, rnicrosoft, аpple
          if (REAL_WORDS.has(token) && !isIdn) continue;
          if (comparable && skeleton(token) === key.skeleton) {
            if (isIdn) add(85, 'homograph', key, `Fake letters imitating “${key.key}”`,
              `“${label}” uses look-alike characters from another alphabet. In plain ASCII it is ${rawLabel}. The real site is ${real(key)}.`);
            else add(isMain ? 75 : 55, 'lookalike', key, `Lookalike of “${key.key}”`,
              `“${token}” swaps similar characters (such as 0/o, 1/l or rn/m). The real site is ${real(key)}.`);
          } else if (isMain && !key.lookOnly && !key.startOnly && !KNOWN_KEYS.has(token) && token.length >= 5) {
            // 3. One or two typos away: gooogle, mircosoft
            const allowed = key.company ? (key.key.length >= 7 ? 1 : 0) : key.key.length >= 9 && key.key !== 'epicgames' ? 2 : key.key.length >= 5 ? 1 : 0;
            if (allowed && Math.abs(token.length - key.key.length) <= allowed) {
              const distance = editDistance(isIdn ? foldConfusables(token) : token, key.key);
              if (distance > 0 && distance <= allowed) {
                const points = key.company ? 35 : key.key.length >= 6 ? 65 : 40;
                add(points, 'typosquat', key, `Misspelling of “${key.key}”`,
                  `“${token}” is ${plural(distance, 'character')} away from “${key.key}”. The real site is ${real(key)}.`);
              }
            }
          }
        }
        if (key.lookOnly) continue;

        // 4. The brand name spelled correctly, on somebody else's domain
        const pieces = label.split(/[-_]/);
        if (key.company) {
          companyName(key, { label, joined, pieces, isMain });
        } else if (joined === key.key) {
          if (isMain) add(key.generic || countryForm(key.brand.keys, host) ? 30 : 50, 'brand-wrong-domain', key, `“${key.key}” on an unofficial domain`,
            `${parts.registrable} is not on the list of domains ${key.brand.name} is known to use.`);
          else add(key.generic ? 10 : 20, 'brand-in-subdomain', key, `Uses the name “${key.key}”`,
            `“${key.key}” is only a subdomain here. The site belongs to ${parts.registrable}.`);
        } else if (pieces.includes(key.key)) {
          add(isMain ? (key.generic ? 25 : 35) : 20, 'brand-combo', key, `Combines “${key.key}” with other words`,
            `${parts.registrable} is not on the list of domains ${key.brand.name} is known to use.`);
        } else if (key.key.length >= 6 && joined.includes(key.key) && (!key.startOnly || new RegExp(`(?:^|[-_\\d])${key.key}`).test(label))) {
          add(15, 'brand-substring', key, `Contains the name “${key.key}”`,
            `${parts.registrable} is not on the list of domains ${key.brand.name} is known to use.`);
        }
      }
    });
    /** Companies: the name alone says little, next to "login" or "delivery" it says a lot. */
    function companyName(key, { joined, pieces, isMain }) {
      const place = `${parts.registrable} is not on the list of domains ${key.brand.name} is known to use.`;
      if (joined === key.key) {
        if (key.word) return;
        if (!isMain) add(15, 'brand-in-subdomain', key, `Uses the name “${key.key}”`, `“${key.key}” is only a subdomain here. The site belongs to ${parts.registrable}.`);
        else if (!countryForm(key.brand.keys, host)) add(30, 'brand-wrong-domain', key, `“${key.key}” on an unofficial domain`, place);
      } else if (pieces.includes(key.key)) {
        add(key.word ? 0 : isMain ? 20 : 15, 'brand-combo', key, `Combines “${key.key}” with other words`, place);
      } else if (!key.word && key.key.length >= 5 && BAIT_WORDS.some((word) => word.length >= 4 && pieces.some((piece) => piece.startsWith(key.key + word) || piece.startsWith(word + key.key)))) {
        add(20, 'brand-combo', key, `Combines “${key.key}” with other words`, place);
      }
    }

    if (!found.length) return null;
    const best = found.sort((a, b) => b.points - a.points)[0];

    // Bait words turn a merely odd name into a typical phishing pattern.
    if (best.id.startsWith('brand-') && best.id !== 'brand-domain-in-subdomain') {
      const rest = [parts.label, parts.subdomain].join('.').replaceAll(best.key.key, '.');
      const tokens = rest.split(/[^a-z0-9]+/);
      // Whole words first; longer ones also count when glued on ("discordnitrofree").
      const bait = BAIT_WORDS.filter((word) => tokens.includes(word) || (word.length >= 5 && rest.includes(word)));
      const strong = bait.some((word) => LOGIN_WORDS.has(word));
      if (bait.length) {
        best.points += best.key.company ? (best.key.word ? (strong ? 40 : 30) : strong ? 45 : 30) : bait.length > 1 ? 40 : 30;
        best.detail += ` It is paired with ${bait.slice(0, 3).map((w) => `“${w}”`).join(', ')}, a common phishing pattern.`;
      }
    }
    delete best.key;
    return best.points ? best : null;
  }

  // ───────────────────────────── Link checks ──────────────────────────

  // Bare "word.tld" text counts as a claimed destination only for endings
  // people write as addresses; otherwise "socket.io" or "README.md" would trip it.
  const TEXT_SUFFIXES = /\.(com|org|net|edu|gov|co\.[a-z]{2}|com\.[a-z]{2})$/;
  const TEXT_EXCEPTIONS = new Set(['asp.net', 'vb.net', 'ado.net', 'java.net', 'paint.net', 'ml.net']);

  /** Hostname a link's visible text claims to lead to, or null. */
  function domainInText(text) {
    if (typeof text !== 'string') return null;
    const clean = text.replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '').trim();
    if (!clean || clean.length > 300) return null;
    const withScheme = clean.match(/^\W{0,2}https?:\/\/([^\s/?#"'<>]+)/i);
    if (withScheme) return normalizeDomain(withScheme[1].split('@').pop());
    const bare = clean.match(/^((?:[\p{L}\p{N}_-]+\.)+[\p{L}\p{N}-]{2,})(?:[/?#]\S*)?[.…]*$/u);
    if (!bare) return null;
    const host = normalizeDomain(bare[1]);
    if (!host || TEXT_EXCEPTIONS.has(host)) return null;
    return /^www\./i.test(bare[1]) || TEXT_SUFFIXES.test(host) || officialBrand(host) ? host : null;
  }

  const safeDecode = (text) => { try { return decodeURIComponent(text); } catch { return text; } };

  /** File names a URL might download: last path segment and query values. */
  function fileNames(url, downloadName) {
    const names = [safeDecode(url.pathname.split('/').pop() ?? '')];
    for (const value of url.searchParams.values()) if (value.length < 300) names.push(value.split(/[\\/]/).pop());
    if (downloadName) names.push(String(downloadName));
    return names.filter((name) => name.includes('.'));
  }

  function downloadSignal(url, downloadName) {
    let best = null;
    for (const name of fileNames(url, downloadName)) {
      const flat = name.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');
      const pieces = flat.toLowerCase().split('.').map((p) => p.trim());
      const ext = pieces.at(-1);
      const risk = Object.hasOwn(RISKY_EXTENSIONS, ext) ? RISKY_EXTENSIONS[ext] : null;
      if (!risk) continue;
      const shown = flat.replace(/\s+/g, ' ').slice(0, 80);
      let signal = { id: 'risky-download', kind: ext, points: risk[0], archive: ARCHIVES.has(ext), title: `Downloads a .${ext} file`,
        detail: `“${shown}” is ${risk[1]}. Only open it if you asked for it and know the source.` };
      if (!ARCHIVES.has(ext) && pieces.length > 2 && DECOY_EXTENSIONS.has(pieces.at(-2))) {
        signal = { id: 'double-extension', kind: ext, points: 80, archive: false, title: `Program disguised as a .${pieces.at(-2)} file`,
          detail: `“${shown}” ends in .${ext}, so it runs as a program. The “.${pieces.at(-2)}” part is a decoy, and Windows hides the real ending by default.` };
      } else if (flat !== name && /[\u202a-\u202e]/.test(name)) {
        signal = { id: 'double-extension', kind: ext, points: 80, archive: false, title: 'File name uses a text-direction trick',
          detail: `Hidden characters reverse part of the name. The real ending is .${ext}.` };
      }
      if (!best || signal.points > best.points) best = signal;
    }
    return best;
  }

  function decodeBing(value) {
    // Bing wraps targets as "a1" + base64url(url)
    try { return atob(value.replace(/^a1/, '').replace(/-/g, '+').replace(/_/g, '/')); } catch { return ''; }
  }

  function parseHttp(text) {
    try {
      const url = new URL(text);
      return /^https?:$/.test(url.protocol) ? url : null;
    } catch {
      return null;
    }
  }

  /** Follows known link wrappers locally (no request). */
  function unwrap(url) {
    let current = url;
    const via = [];
    for (let depth = 0; depth < 3; depth++) {
      const wrapper = WRAPPERS.find((w) => w.host.test(current.hostname) && w.path.test(current.pathname));
      const raw = wrapper?.params.map((p) => current.searchParams.get(p)).find(Boolean);
      const next = raw && parseHttp(wrapper.decode === 'bing' ? decodeBing(raw) : raw);
      if (!next) break;
      via.push(current.hostname);
      current = next;
    }
    return { url: current, via };
  }

  const levelFor = (score) => (score >= THRESHOLDS.danger ? 'danger' : score >= THRESHOLDS.caution ? 'caution' : 'safe');

  /**
   * Scores one link.
   *
   * @param {object} input
   * @param {string} input.href           absolute URL
   * @param {string} [input.rawHref]      href exactly as written (reveals obfuscated IPs)
   * @param {string} [input.text]         visible link text
   * @param {string} [input.downloadName] value of the anchor's download attribute
   * @param {string} [input.pageHost]     host of the page that contains the link
   * @param {Set|Array} [input.allow]     user's allowlist
   * @param {Set|Array} [input.block]     user's blocklist
   * @param {object} [input.ratings]      { domain: 1..5 } set by the user
   */
  function analyzeLink(input) {
    const href = String(input.href ?? '').trim();
    let original;
    try { original = new URL(href); } catch { return { ok: false, error: 'That is not a web address. Try something like example.com/page.' }; }

    const reasons = [];
    const add = (id, points, title, detail, kind = '') => reasons.push({ id, points, title, detail, ...(kind && { kind }) });
    const textHost = domainInText(input.text);
    let via = [];

    if (!/^https?:$/.test(original.protocol)) {
      if (/^(javascript|data|vbscript|file|blob):$/.test(original.protocol)) {
        add('script-url', 70, `Uses a ${original.protocol} address`,
          'This runs code or opens local content instead of visiting a website. Never paste one of these into the address bar for someone else.');
        return finish({ url: original, host: '', parts: { registrable: '', subdomain: '' }, tag: 'caution' });
      }
      return { ok: false, error: `“${original.protocol}” addresses are not web links, so there is nothing to score.` };
    }

    const unwrapped = unwrap(original);
    const url = unwrapped.url;
    via = unwrapped.via;
    const host = url.hostname.replace(/\.$/, '');
    const parts = splitHost(host);
    const privateHost = isPrivateHost(host);
    const brand = officialBrand(host);
    const userContent = USER_CONTENT_HOSTS.some((d) => hostMatches(host, d));
    const sameSite = Boolean(input.pageHost) && registrableDomain(input.pageHost) === parts.registrable;

    const blockedBy = findDomain(host, input.block);
    const allowedBy = findDomain(host, input.allow);
    // The more specific entry wins; a tie goes to the block.
    if (blockedBy && !(allowedBy && allowedBy.length > blockedBy.length)) {
      add('custom-block', 90, 'On your blocklist', `You blocked ${blockedBy}. This is your own rule, not a security finding.`);
      return finish({ url, host, parts, tag: 'blocked', brand });
    }
    if (allowedBy) return finish({ url, host, parts, tag: 'allowed', brand });

    // — Tricks that matter no matter who owns the domain —
    if (url.username || url.password) {
      const shown = safeDecode(url.username);
      const looksLikeSite = /\.[a-z]{2,}/i.test(shown);
      add('userinfo', looksLikeSite ? 75 : 50, 'Text before an @ hides the real site',
        `Browsers ignore “${shown.slice(0, 60)}”. The link really opens ${host}.`);
    }

    if (textHost && registrableDomain(textHost) !== parts.registrable && !allowedPair(textHost, brand, original)) {
      const claimed = officialBrand(textHost);
      add('deceptive-text', claimed ? 75 : 40, 'Link text shows a different site',
        `The text says ${toUnicodeHost(textHost)}, but the link opens ${toUnicodeHost(host)}.`);
    }

    // — Who owns the host —
    if (!brand && !privateHost && !sameSite) {
      if (isIPv4(host) || isIPv6(host)) {
        const written = String(input.rawHref ?? href).match(/^\s*[a-z]+:[\\/]*(?:[^\\/?#@]*@)?([^\\/?#:]*)/i)?.[1] ?? '';
        const disguised = isIPv4(host) && written && written !== host && !written.startsWith('[');
        add('raw-ip', disguised ? 70 : 45, disguised ? 'Disguised IP address' : 'Raw IP address instead of a name',
          disguised ? `“${written}” is another way to write ${host}. Real sites do not do this.`
            : `${host} has no domain name, so nothing shows who runs it.`);
      } else {
        hostSignals();
      }
    }

    if (SHORTENERS.has(host.replace(/^www\./, '')) && url.pathname.length > 1) {
      const short = host.replace(/^www\./, '');
      const home = SHORTENER_HOME[short]?.some((d) => input.pageHost && hostMatches(input.pageHost, d));
      if (home) add('shortener', 5, 'Shortened by this platform', `${short} links are how this site writes every link, so the destination is not visible here.`);
      else if (!sameSite) add('shortener', 35, 'Shortened link hides its destination',
        `${short} will forward you somewhere this check cannot see. Ask the sender for the full address if you are unsure.`);
    }

    if (!privateHost && (!brand || USER_DOWNLOAD_HOSTS.some((d) => hostMatches(host, d)))) {
      const download = downloadSignal(url, input.downloadName);
      if (download) {
        const known = brand && download.id === 'risky-download';
        add(download.id, known ? (download.archive ? 15 : 30) : download.points, download.title,
          download.detail + (known ? ` ${brand.name} hosts it, but anyone can upload there.` : ''), download.kind);
      }
    }

    if (!brand && !privateHost && !sameSite && !officialCompany(host)) pathSignals();

    if (userContent) add('user-content', 10, 'Anyone can publish here',
      `${brand ? brand.name : parts.registrable} runs this service, but the page itself could be made by anyone. Do not enter passwords.`);

    for (const [name, value] of url.searchParams) {
      const nested = /^https?:\/\//i.test(value) ? parseHttp(value) : null;
      if (nested && registrableDomain(nested.hostname) !== parts.registrable) {
        add('nested-redirect', 10, 'May forward to another site', `The “${name.slice(0, 30)}” parameter contains an address on ${nested.hostname}.`);
        break;
      }
    }

    if (url.protocol === 'http:' && !privateHost) add('no-https', 10, 'Not encrypted', 'Uses http://, so others on the network can read or change the page.');

    const ratedAs = findDomain(host, input.ratings && new Set(Object.keys(input.ratings)));
    const rating = ratedAs ? input.ratings[ratedAs] : 0;
    if (rating && rating <= 2) add('low-rating', 35, `You rated this site ${rating} out of 5`, `From your own notes on ${ratedAs}.`);

    return finish({ url, host, parts, brand, trusted: brand && !userContent });

    /** Checks on the hostname itself; only for unknown, public, cross-site hosts. */
    function hostSignals() {
      const signal = brandSignal(host);
      if (signal) add(signal.id, signal.points, signal.title, signal.detail);

      if (host.includes('xn--') && signal?.id !== 'homograph') {
        const mixed = toUnicodeHost(host).split('.').some((label) => scriptsIn(label).length > 1);
        const readable = toUnicodeHost(host);
        if (mixed) add('mixed-script', 50, 'Mixes alphabets in one word', `“${readable}” combines letters from different alphabets, a common way to fake a name.`);
        else if (/^[\x00-\x7f]+$/.test(foldConfusables(parts.label.startsWith('xn--') ? toUnicodeHost(parts.label) : parts.label)) && !SCRIPTS.Latin.test(toUnicodeHost(parts.label)))
          add('mixed-script', 40, 'Foreign letters that look like Latin ones', `“${readable}” can be mistaken for a Latin-alphabet name. In ASCII it is ${host}.`);
        else add('punycode', 5, 'International domain name', `Shown as “${readable}”, registered as ${host}. Normal for non-English sites.`);
      }

      const network = DELIVERY_NETWORKS.has(parts.registrable);
      const above = parts.subdomain.split('.').filter((label) => label && label !== 'www');
      if (above.length >= 3 && !network) add('many-subdomains', above.length >= 4 ? 20 : 10, 'Unusually many subdomains',
        `${above.length} levels come before ${parts.registrable}, which can push the real owner out of view.`);
      // "co.jp.evil.example", "shop.com.evil.example" and "usps.com-track.example"
      const early = signal?.id === 'brand-domain-in-subdomain' || network || CARRIERS.test(parts.label) || parts.suffix === 'eu.org' ? null
        : `${parts.subdomain}.${parts.label}.`.match(/(?:^|\.)((?:(?!www\.)[a-z0-9-]+\.(?:com|net|org)|(?:co|com|or|ne)\.(?:jp|uk|br|au|in|kr|za|nz|mx|tr))(?=[.-]))/)?.[1];
      if (early) add('early-ending', 45, `Has “.${early.split('.').slice(early.startsWith('co') ? 0 : 1).join('.')}” in the middle`,
        `It looks like it ends there, but the owner is always at the end: ${parts.registrable}.`);

      const tld = host.split('.').pop();
      if (TLD_HIGH_ABUSE.has(tld)) add('risky-tld', 30, `“.${tld}” is often abused`,
        `This ending is over-represented in spam and phishing reports. Many .${tld} sites are fine.`);
      else if (TLD_MORE_ABUSE.has(tld)) add('risky-tld', 20, `“.${tld}” is often abused`,
        `This ending is over-represented in spam and phishing reports. Many .${tld} sites are fine.`);
      else if (TLD_MILD_ABUSE.has(tld)) add('risky-tld', 10, `“.${tld}” is sometimes abused`, 'A weak signal by itself.');

      if (HOME_SERVERS.has(parts.suffix)) add('home-server', 35, 'A free name for someone’s own computer',
        `Names under ${parts.suffix} are free, need no real identity and are thrown away quickly. Scams use them a lot. If it is your own or a friend’s server, it is fine.`);
      else if (parts.hosting) add('free-hosting', FREE_HOSTS_ABUSED.has(parts.suffix) ? 30 : FREE_HOSTS_MIXED.has(parts.suffix) ? 20 : 10, 'Free hosting',
        `Anyone can create a site under ${parts.suffix}${FREE_HOSTS_ABUSED.has(parts.suffix) ? ', and scams do it a lot. Do not type a password there' : ''}.`);
      const cheap = isCheap(host);
      const crowded = above.find((label) => (label.match(/-/g)?.length ?? 0) >= 3 && !/\b(?:prod|dev|stage|staging|test|origin|uat|qa|api)\b/.test(label) && baitIn(label).some((word) => LOGIN_WORDS.has(word)));
      if (crowded) add('many-hyphens', 30, 'A whole phrase in front of the real name', `“${crowded.slice(0, 60)}” is made to be read as the address. The site belongs to ${parts.registrable}.`);
      else if ((parts.label.match(/-/g)?.length ?? 0) >= 3 && !parts.label.startsWith('xn--')) add('many-hyphens', 10, 'Many hyphens in the name', `“${parts.label}” is an unusual pattern for an established site.`);
      const random = cheap && [parts.label, ...above].find(looksRandom);
      if (random) add('random-name', 15, 'The name looks random', `“${random.slice(0, 60)}” reads like letters picked by a program, as throwaway sites have.`);
      if (!signal || !signal.id.startsWith('brand-')) {
        const own = baitIn(parts.label), other = baitIn(parts.subdomain).filter((word) => !own.includes(word));
        const login = own.filter((word) => LOGIN_WORDS.has(word));
        const points = login.length >= 2 ? 35 : login.length && (own.length > 1 || other.length) ? 25 : login.length && cheap ? 20 : login.length ? 10 : other.length >= 2 ? 15 : 0;
        if (points) add('bait-words', points, 'Name built from alarm words', `Contains ${[...own, ...other].slice(0, 4).map((w) => `“${w}”`).join(', ')}.`);
      }
      if (url.port) add('odd-port', 10, 'Unusual port', `Connects to port ${url.port} instead of the standard one.`);
    }

    /** Checks on the rest of the address; for the same hosts. */
    function pathSignals() {
      const path = safeDecode(url.pathname).toLowerCase();
      const folders = path.split('/').filter(Boolean);
      // A page inside WordPress's own folders was put there by someone who broke in.
      if (/\/wp-(?:includes|content|admin\/(?:css|images|includes|js|maint|network|user))\/(?:.*\/)?(?:[^/]+\.(?:php\d?|s?html?)|[^/.]*)$/.test(path)) {
        add('system-folder', 40, 'A page hidden in a system folder', 'It sits where a website keeps its own program files, not pages. Scammers hide pages there after breaking into a site.');
      } else if (/\/(?:images?|img|css|js|fonts|tmp|temp|cache|logs|libraries|includes|language|components\/com_\w+|modules\/mod_\w+|media\/system)\/(?:.*\/)?[^/]+\.(?:php\d?|s?html?)$/.test(path)) {
        add('system-folder', 30, 'A page in a folder for pictures or program files', 'Websites do not usually keep pages there. Scammers hide them in such folders after breaking into a site.');
      }
      if (/\b(?:webscr|web\.scr|cgi-bin\/webscr|webapps\/mpp|ebayisapi)\b|[?&]cmd=_?(?:login|account|home)/.test(path + url.search.toLowerCase())) {
        add('copied-address', 45, 'Copies the address of a PayPal or eBay page', `Those pages exist on paypal.com and ebay.com. This is ${parts.registrable}.`);
        return;
      }
      const asked = [...url.searchParams.keys()].map((key) => key.toLowerCase().split('/')[0]); // "?battle.net/login"
      const inside = [...folders, ...asked].map((folder) => folder.replace(/^www\./, '')).find((folder) => /^(?:[a-z0-9-]+\.){1,3}[a-z]{2,3}$/.test(folder) && (officialBrand(folder) || officialCompany(folder)));
      if (inside) { add('brand-in-path', 35, `“${inside}” is only a folder here`, `The site belongs to ${parts.registrable}. Anyone can name a folder after a company.`); return; }
      const named = BRAND_KEYS.find((key) => key.key.length >= 3 && !key.lookOnly && folders.some((folder) => folder.replace(/^[~.]|[\d_-]+$|\.(?:php|html?)$/g, '') === key.key));
      if (named) {
        const bait = folders.filter((folder) => folder.length <= 24).join('/').split(/[^a-z]+/).filter((word) => LOGIN_WORDS.has(word));
        const points = (named.word || named.generic ? 0 : 15) + (bait.length ? 25 : 0);
        if (points) add('brand-in-path', points, `“${named.key}” is only a folder here`, `The site belongs to ${parts.registrable}. Anyone can name a folder after a company.${bait.length ? ` Together with “${bait[0]}” that is typical for a copied sign-in page.` : ''}`);
      }
      const page = folders.at(-1)?.slice(0, 40) ?? '';
      if (isCheap(host) && [...LOGIN_WORDS].some((word) => word.length > 4 && page.includes(word))) add('login-page', 15, 'A sign-in page on a throwaway address', 'Real services keep their sign-in page on their own address.');
      if (/[?&#=/][\w.+-]{2,}(?:@|%40)[\w-]+\.[a-z]{2,}(?:$|[&#/])/i.test(url.search + url.hash)) add('email-inside', 10, 'Carries an email address', 'Fake sign-in pages use this to fill in your name already. Newsletters do it too.');
    }

    /** Text and target differ, but both belong to one brand, or the text names the wrapper. */
    function allowedPair(claimedHost, targetBrand, outer) {
      const claimedBrand = officialBrand(claimedHost);
      if (claimedBrand && targetBrand && claimedBrand.id === targetBrand.id && !userContent) return true;
      // A platform's own shortener (t.co on X) legitimately shows the real domain as text.
      const home = SHORTENER_HOME[outer.hostname];
      return Boolean(home?.some((d) => input.pageHost && hostMatches(input.pageHost, d)));
    }

    function finish({ url: target, host: finalHost, parts: split, tag, brand: owner = null, trusted = false }) {
      const score = Math.min(100, reasons.reduce((sum, r) => sum + r.points, 0));
      const level = levelFor(score);
      const resolvedTag = tag ?? (level !== 'safe' ? 'caution' : trusted ? 'trusted' : 'unknown');
      reasons.sort((a, b) => b.points - a.points);
      return {
        ok: true,
        href: original.href,
        target: target.href,
        via,
        host: finalHost,
        displayHost: toUnicodeHost(finalHost),
        registrable: split.registrable,
        textHost,
        text: typeof input.text === 'string' ? input.text.replace(/\s+/g, ' ').trim().slice(0, 200) : '',
        sameSite: Boolean(input.pageHost) && registrableDomain(input.pageHost) === split.registrable,
        score, level, label: LEVEL_LABELS[level],
        tag: resolvedTag, tagLabel: TAG_LABELS[resolvedTag],
        brand: owner?.name ?? null,
        summary: summarize(level, resolvedTag, owner),
        reasons,
      };
    }

    function summarize(level, tag, owner) {
      if (tag === 'allowed') return 'On your allowlist, so checks are skipped.';
      if (reasons.length && level !== 'safe') return reasons[0].title;
      if (tag === 'trusted') return `Official ${owner.name} domain`;
      if (reasons[0]?.points >= 10) return `Minor note: ${reasons[0].title}`;
      return 'No local red flags found';
    }
  }

  /** Parses loose input from the "paste a link" box: URL, bare domain, Markdown or HTML link. */
  function parsePastedLink(input) {
    const text = String(input ?? '').trim();
    const markdown = text.match(/^\[([^\]]*)\]\(\s*<?([^)\s>]+)>?[^)]*\)$/);
    if (markdown) return { href: typedAddress(markdown[2]), text: markdown[1] };
    const html = text.match(/^<a\b[^>]*\bhref\s*=\s*["']?([^"'\s>]+)["']?[^>]*>([\s\S]*?)<\/a>$/i);
    if (html) return { href: typedAddress(html[1].replaceAll('&amp;', '&')), text: html[2].replace(/<[^>]+>/g, '') };
    return { href: typedAddress(text), text: '' };
  }

  /**
   * Typed text as an address, or '' if it cannot be one. Browsers accept almost anything after
   * https://, such as "asdf", "some words" or "123", and nothing in those looks risky. Without
   * this check they would score "Safe".
   */
  function typedAddress(text) {
    if (/^(javascript|data|vbscript|file|blob|mailto|tel|ftp):/i.test(text)) return text;
    const complete = /^https?:/i.test(text);
    const href = complete ? text : 'https://' + text.replace(/^\/+/, '');
    let host;
    try { host = new URL(href).hostname.replace(/\.$/, ''); } catch { return ''; }
    if (host.startsWith('[')) return href; // IPv6
    // Browsers read any number as an IP address. Scams hide behind those too, but then with http:// in front.
    if (/^\d+(\.\d+){3}$/.test(host)) return complete || /^\/*(\d+\.){3}\d+(?![\d.])/.test(text) ? href : '';
    return /^([a-z\d_-]+\.)+[a-z][a-z\d-]*[a-z\d]$/.test(host) ? href : '';
  }

  /** Breaks a URL into labelled parts for the "Inspect Only" view. Opens nothing. */
  function inspectUrl(href) {
    let url;
    try { url = new URL(href); } catch { return []; }
    const rows = [];
    const add = (name, value, note = '') => rows.push({ name, value: String(value), note });
    if (!url.hostname) return [{ name: 'Address', value: href.slice(0, 500), note: '' }];
    const parts = splitHost(url.hostname);
    add('Connection', url.protocol.slice(0, -1), url.protocol === 'https:' ? 'encrypted' : 'not encrypted');
    if (url.username) add('Ignored text before @', safeDecode(url.username), 'has no effect on where the link goes');
    add('Owner domain', toUnicodeHost(parts.registrable), 'the part that decides who runs the site');
    if (parts.subdomain) add('Subdomain', toUnicodeHost(parts.subdomain), 'chosen freely by the owner');
    if (url.hostname.includes('xn--')) add('ASCII form', url.hostname, 'international name as registered');
    if (url.port) add('Port', url.port);
    if (url.pathname !== '/') add('Path', safeDecode(url.pathname));
    for (const [name, value] of [...url.searchParams].slice(0, 25)) {
      add(`Parameter ${name}`, value.slice(0, 300) || '(empty)', TRACKING_PARAMS.includes(name) ? 'tracking' : parseHttp(value) ? 'contains another address' : '');
    }
    if (url.hash) add('Fragment', safeDecode(url.hash.slice(1)).slice(0, 300), 'stays in the browser');
    return rows;
  }

  /** hxxps://example[.]com — safe to paste into a chat or report. */
  const defang = (href) => href.replace(/^http/i, 'hxxp').replace(/^([^/]*\/\/[^/]*)/, (m) => m.replaceAll('.', '[.]'));

  root.heuristics = Object.freeze({
    THRESHOLDS, LEVEL_LABELS, TAG_LABELS, BRANDS, COMPANIES, SHORTENERS, TRACKING_PARAMS, GOOGLE_SUFFIXES,
    RISKY_EXTENSIONS, ARCHIVES, DECOY_EXTENSIONS,
    analyzeLink, parsePastedLink, inspectUrl, defang, unwrap,
    splitHost, registrableDomain, hostMatches, findDomain, normalizeDomain, isPrivateHost, officialBrand, officialCompany, countryForm,
    decodePunycode, toUnicodeHost, skeleton, foldLookalikes, editDistance, domainInText,
  });
})();
