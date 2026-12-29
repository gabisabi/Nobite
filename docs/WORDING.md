# How Nobite judges the wording of a message

Two things look at the text of an email or message. Both run on your device and send nothing.

1. **Rules** for known tricks, such as “your account is limited” or “send me the code”. They are in `extension/shared/email.js`.
2. **A word table** in `extension/shared/wording_table.js`: about 2,500 words and pairs of neighbouring words, each with a weight. Above zero is more common in scams, below zero in honest messages. The score is a start value plus the sum of the weights, divided by the square root of the number of different words. Nobite names the phrases that counted most, so you can judge for yourself.

The word table never leads to “Danger” alone. That takes a second kind of sign, such as a false sender, a suspicious link or a known trick.

## What it learned from

Collections of scam and honest messages that others published under open licences. Thank you to the people who made them. The table holds single words and pairs, and no messages, names or addresses.

| Collection | Licence | Used for |
|---|---|---|
| [scam-shield-sms](https://huggingface.co/datasets/rasheq/scam-shield-sms) by rasheq | CC BY 4.0 | Scam and honest text messages |
| [aura-phishing-email-corpus](https://huggingface.co/datasets/kudzaiprichard/aura-phishing-email-corpus) by kudzaiprichard, which brings together the Nazario, Nigerian Fraud, SpamAssassin, CEAS 2008, TREC 2007 and Enron collections | CC BY 4.0 | Real scam and honest emails |
| [synthetic-phishing-emails](https://huggingface.co/datasets/DaveyD347/synthetic-phishing-emails) by DaveyD347 | Apache 2.0 | Made-up emails of both kinds |
| [phishing-email-detection-synthetic](https://huggingface.co/datasets/infosec4tc/phishing-email-detection-synthetic) by infosec4tc | CC BY 4.0 | The same |
| [phishing_benign_email_dataset](https://huggingface.co/datasets/darkknight25/phishing_benign_email_dataset) by darkknight25 | MIT | The same |
| [LLMGen-Phishing-Email-Dataset](https://huggingface.co/datasets/Dizzzy0x00/LLMGen-Phishing-Email-Dataset) by Dizzzy0x00 | Apache 2.0 | The same |
| [Marketing-Emails](https://huggingface.co/datasets/marketeam/Marketing-Emails) by marketeam | MIT | Honest adverts |
| [multiclass-email-classification](https://huggingface.co/datasets/imnim/multiclass-email-classification) by imnim | MIT | Honest emails |

Used only to measure, never to learn: [customer_care_emails](https://huggingface.co/datasets/rtweera/customer_care_emails) by rtweera (GPL 3.0), [PhishingURLsANDBenignURLs](https://huggingface.co/datasets/Mitake/PhishingURLsANDBenignURLs) by Mitake (CC BY-SA 4.0), and the Cisco Umbrella list of popular addresses. The link checks were written by hand and improved by looking at what they missed.

**Left out on purpose:** names, countries, nationalities, religions, currencies of single countries, and expressions typical of one country's English. Who writes a message, or where they come from, is no sign of a scam.

## How well it works

Four of every ten messages and links were set aside at the start, never used to improve anything, and checked once the rules were finished. “Noticed” means Caution or Danger.

| Set aside | Number | Before the word table and new rules | Now |
|---|---|---|---|
| Scam links | 21,819 | 15% noticed | **38%** noticed |
| Ordinary links | 49,441 | 0.2% wrongly warned | 0.2% |
| Popular site names | 35,152 | 0.7% wrongly warned | 0.6% |
| Real phishing emails | 201 | 42% noticed | **79%** noticed |
| Real “fortune” and advance-fee emails | 471 | 71% noticed | **93%** noticed |
| Made-up scam emails | 2,329 | 55% noticed | **88%** noticed |
| Real honest emails | 6,375 | 1.3% wrongly warned, 0.19% as Danger | 1.2%, 0.09% as Danger |
| Made-up or modern honest emails | 4,879 | 0.8% wrongly warned | 0.6% |
| Real scam text messages | 2,067 | 7% noticed | **51%** noticed |
| Made-up scam text messages | 1,474 | 10% noticed | **72%** noticed |
| Honest text messages | 3,771 | 0.3% wrongly warned | 0.6% |

**Read these numbers with care.**

- The set-aside messages come from the same collections as the ones it learned from. New kinds of scams will be missed more often.
- Most of the real emails are from 2002 to 2015. Attached files and hidden link addresses were not part of the collections, so those checks are not measured here.
- Most scam links that are missed look completely ordinary, or lead to an honest site that was broken into. Nothing in the address gives them away.
- Text messages are often too short to say much, and links had been removed from many of them.
- English only.

## Make the table again

You need Python with `pandas` and `scikit-learn` 1.10, and Node.js. Download the collections into one folder under these names: `sms.csv` and `sms_train.csv` (scam-shield-sms), `CEAS_08.csv`, `Nazario.csv`, `Nazario_5.csv`, `Nigerian_Fraud.csv`, `SpamAssasin.csv` and `TREC_07.csv` (aura), `davey_train.jsonl`, `davey_test.jsonl` and `davey_validation.jsonl` (synthetic-phishing-emails), `infosec.jsonl`, `dark.jsonl`, `llmgen.csv`, `marketing.csv` and `imnim.json`. They contain real scam addresses: do not open any.

```bash
python3 -I tools/wording/collect.py <folder>
```

```bash
node tools/wording/words.mjs <folder>
```

```bash
python3 -I tools/wording/train.py <folder> extension/shared/wording_table.js
```
