import {
  AUDITION_LEVEL_QUESTIONS,
  getAuditionLevelQuestions,
} from '../src/data/auditionData.js';
import type { AuditionScore, AuditionSubmission } from '../src/types/audition.js';

// Les questions d'opinion (appareil préféré, proposition de projet) ne sont pas notées.
const correctOptionByQuestionId: Record<string, string> = {
  'n1-combien-de-bits-y-a-t-il-dans-un-octet': '8593ff6a-80d7-40c6-8b1f-2e1e71bf800a',
  'n1-quel-est-le-role-d-un-routeur': '836df633-4e10-464a-8025-4a8febe16ff8',
  'n1-complete-la-suite-2-4-8-16': '2dd6109e-7b6a-4b01-b52c-d1cf45e7da67',
  'n1-quel-composant-est-le-cerveau-de-l-ordinateur': 'f383e8f9-2d57-4920-9db5-e32b07eff671',
  'n1-quel-est-le-role-d-un-systeme-d-exploitation': '7ef91e01-d748-40ea-94a7-50ba0eba4470',
  'n1-lequel-de-ces-elements-est-un-langage-de-programmation': '119f3aa7-10bf-4b12-8f60-22ca866faae2',
  'n1-quelle-unite-mesure-la-capacite-de-stockage-d-un-disqu': '6993b7f2-3790-44b9-9b45-1a7664c7f35a',
  'n1-que-signifie-www-dans-une-adresse-web': '6d8ca139-8701-4905-af7e-7b00a04e8ebb',
  'n1-lequel-de-ces-peripheriques-est-un-peripherique-d-entr': '5f5031c9-92cb-4d31-a9e0-ec9cc9c5497d',
  'n1-que-designe-la-ram-d-un-ordinateur': 'acd643c6-c388-45ff-b436-3fd35f34cac2',
  'n1-quel-est-le-resultat-de-5-3-2': '6b521071-0c7e-41a8-ac26-d7939c447956',
  'n1-qu-est-ce-qu-une-variable-en-programmation': 'fe69d2d1-88cd-42bf-b732-7cbdbf58b4a6',
  'n1-quel-symbole-sert-a-affecter-une-valeur-a-une-variable': 'c5b89739-b0c9-46db-915e-5e3a7318c7fb',
  'n1-que-fait-la-commande-print-bonjour-en-python': '0efb91f9-2389-41af-840b-4a33784856fa',
  'n1-quelle-unite-mesure-la-frequence': '277fcbc1-0fac-4df3-879e-c84f59b7ac0f',
  'n1-un-signal-numerique-prend-quelles-valeurs': '4234c45a-1b78-4a24-937e-44174676378d',
  'n1-cite-un-exemple-de-support-de-transmission': 'support-fibre',
  'n2-que-vaut-1011-binaire-en-decimal': '44e3fbf5-1778-444e-ada8-bddc02e2b5e4',
  'n2-que-fait-une-boucle-for': '84ff969b-f85c-4d04-a350-6c9354f41375',
  'n2-quelle-couche-du-modele-osi-gere-le-routage-ip': 'f8060cd7-0c76-4a4b-a216-9c0829900e90',
  'n2-quelle-est-la-loi-d-ohm': 'cb67f4ba-b383-4730-b887-59bca01c0ece',
  'n2-ecris-l-algorithme-en-pseudo-code-ou-dans-le-langage-d': 'max-parcours',
  'n2-que-renvoie-len-4-8-15-en-python': 'ce2ccc2a-bac7-4003-a559-6287029f66fc',
  'n2-une-adresse-ipv4-est-composee-de-combien-d-octets': '0dcd1af6-88b0-4449-83e3-836824eef870',
  'n2-quelle-est-la-representation-binaire-du-nombre-5': 'b9d2e429-0315-4169-b844-259e739b3392',
  'n2-quel-composant-relie-et-alimente-en-communication-tous': '3c7e5599-6d59-4357-9cf7-f454ff6c1762',
  'n2-quelle-est-la-longueur-d-une-adresse-mac': '54e78888-0366-45ac-9c34-c3efe5847177',
  'n2-quelle-unite-mesure-la-resistance-electrique': 'c5bcd1ae-b337-45d6-b420-cf750ad4c30b',
  'n2-quelle-porte-logique-donne-1-uniquement-si-ses-deux-en': '5bed4dc0-83d3-43ed-8fa3-9b3beb8672cb',
  'n2-quel-est-le-resultat-de-7-3': '418e1e18-a1f4-4d3a-acba-19184547a4cf',
  'n2-quel-mot-cle-permet-d-ecrire-une-condition-en-python': '5b03ec82-74c7-45bf-a625-1553a35d0b5f',
  'n2-quel-type-de-donnees-sert-a-stocker-du-texte': '29dae41a-496d-41f6-b877-373e89020bf6',
  'n2-quel-composant-stocke-une-charge-electrique': 'b8b12020-1cac-4ec0-8b76-3c94fd29daeb',
  'n2-quelle-est-la-frequence-d-un-signal-de-periode-0-01-s': '8baa4f19-205e-4b9c-9a61-7d5f5d0d0c55',
  'n2-quelle-est-la-difference-entre-un-signal-analogique-et': 'signal-continu-discret',
  'n3-quelle-est-la-complexite-d-une-recherche-dichotomique': '0c029e29-e053-499c-ad89-a66d6ac0a3b9',
  'n3-quel-protocole-de-transport-est-fiable-et-oriente-conn': 'a7ef6d5d-a2b8-44e7-9825-5b8736cb91b2',
  'n3-quelle-clause-sql-permet-de-filtrer-les-lignes-d-une-t': '38d4c771-2e31-4e19-8e21-0dc8f8d9a071',
  'n3-quelle-est-la-difference-entre-la-modulation-am-et-la-': 'am-fm-amplitude-frequence',
  'n3-explique-ce-qui-se-passe-entre-la-saisie-d-une-url-dan': 'url-dns-http-html',
  'n3-quelle-structure-de-donnees-fonctionne-selon-le-princi': '97eec78b-cfaf-4457-b82b-d0369ec46613',
  'n3-quel-est-le-role-du-protocole-dns': '15f748c0-c213-4a28-8aa2-0e9ec304d8dc',
  'n3-quelle-est-l-adresse-ipv4-de-bouclage-localhost': 'c4d77e5c-0aea-4039-9fd9-2cd6f1eca33e',
  'n3-quel-est-le-masque-de-sous-reseau-correspondant-a-un-p': '1c5761eb-fcef-4d5c-af8c-3f8ab1fe639a',
  'n3-quel-port-est-utilise-par-defaut-par-https': '70dfe020-a698-49b4-9a8e-daa3e3f45095',
  'n3-quel-equipement-commute-les-trames-au-niveau-de-la-cou': '24dc9a75-7330-4b90-ae8b-ccc317a6fdd1',
  'n3-quelle-est-la-valeur-hexadecimale-du-nombre-decimal-25': '57df60ad-19d2-48d1-a16e-1a2f52c6a2ee',
  'n3-quel-algorithme-de-tri-a-une-complexite-moyenne-en-o-n': 'fe1627c0-d917-49f8-a44b-a637022e6772',
  'n3-en-programmation-orientee-objet-quel-concept-permet-a-': 'a79af23b-9277-4c33-987f-5d319f01c271',
  'n3-quelle-commande-git-enregistre-les-modifications-dans-': 'f37ea8c4-47b8-4c5d-8ee0-d51d13e202c2',
  'n3-que-mesure-le-decibel-db': '3f290239-8276-400c-9ed4-7d8ea5153d69',
  'n3-quelle-modulation-numerique-utilise-deux-etats-de-phas': '96add940-7355-425b-aeef-eff29c95be6c',
  'n3-quelle-est-la-difference-entre-debit-et-bande-passante': 'debit-bp-definition',
  'n4-quelle-est-la-condition-de-shannon-nyquist-pour-echant': '7a9e2065-1699-4635-ae4c-904c04f23a13',
  'n4-a-quoi-sert-un-vlan': '1c5d8e74-9c96-480f-af14-0e7baeb09472',
  'n4-le-chiffrement-a-cle-publique-est-il-symetrique-ou-asy': '1f21b16f-8192-4c89-8b8b-fc46beca1509',
  'n4-quelle-est-la-difference-entre-un-processus-et-un-thre': 'processus-memoire',
  'n4-quelle-est-la-difference-entre-http-et-https': 'https-tls',
  'n4-a-quoi-sert-le-nat-dans-un-reseau': '53b41674-60a9-47e9-903d-e299e9480273',
  'n4-quelle-est-la-fonction-principale-d-un-pare-feu': '6066fbe8-1e88-4ee2-880b-8e31ebcd4635',
  'n4-lequel-de-ces-algorithmes-de-chiffrement-est-asymetriq': '8d707102-1201-475d-9e7a-2cc1b8387557',
  'n4-que-produit-une-fonction-de-hachage': 'c0880513-0dd9-41b5-a44b-4c604c1bd600',
  'n4-quel-protocole-permet-un-acces-distant-securise-a-un-s': 'b26002cc-307a-498d-9495-aae80875f87f',
  'n4-dans-la-virtualisation-quel-logiciel-gere-les-machines': 'd652123b-a790-487b-bffc-293706e82e2e',
  'n4-que-garantit-l-atomicite-d-une-transaction-proprietes-': 'b6d1d6c5-9822-4f5e-a442-83b4368a2e14',
  'n4-quel-est-le-principe-d-une-api-rest': '2e4dc269-3532-4381-9b0f-bca82a138040',
  'n4-qu-est-ce-qu-une-injection-sql': 'eb5528bc-c038-4545-9791-d529a9efeb4d',
  'n4-quelle-est-la-formule-de-la-capacite-de-shannon': 'af16733f-4e8a-4bba-9fb1-7974e328bc68',
  'n4-a-quoi-sert-l-ofdm': '08f68046-7453-46c1-b375-f3c08f558bfe',
  'n4-compare-la-4g-et-la-5g-sur-trois-points-techniques': 'reseau-5g-superieure',
};

const questionsById = new Map(
  Object.values(AUDITION_LEVEL_QUESTIONS)
    .flat()
    .map((question) => [question.id, question])
);

for (const [questionId, optionId] of Object.entries(correctOptionByQuestionId)) {
  const question = questionsById.get(questionId);
  if (!question?.options?.some((option) => option.tallyId === optionId)) {
    throw new Error(`Clé de correction invalide pour la question ${questionId}.`);
  }
}

export function getAuditionScore(
  submission: AuditionSubmission
): AuditionScore | null {
  if (!submission.level || !submission.track) return null;

  const scoredQuestions = getAuditionLevelQuestions(
    submission.level,
    submission.track
  ).filter((question) =>
    Object.prototype.hasOwnProperty.call(correctOptionByQuestionId, question.id)
  );
  if (scoredQuestions.length === 0) return null;

  const answersByQuestionId = new Map(
    submission.answers.map((answer) => [answer.questionId, answer.value])
  );

  return {
    score: scoredQuestions.filter(
      (question) =>
        answersByQuestionId.get(question.id) === correctOptionByQuestionId[question.id]
    ).length,
    total: scoredQuestions.length,
  };
}
