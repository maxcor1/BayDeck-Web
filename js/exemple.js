// Les exemples proposés sur l'accueil quand il n'y a encore aucun projet : un petit projet de départ par langage.
// Les titres et les descriptions affichés sont dans les textes (accueil.exemplesListe), avec les mêmes identifiants.

/** Le README de chaque exemple : un titre, la commande pour le lancer sur son ordinateur, et une invitation à le modifier. */
const lisezMoi = (titre, lancer) => `# ${titre}

Un petit projet d'exemple. Modifie-le, ou crée le tien.
${lancer ? `\nPour le lancer sur ton ordinateur : \`${lancer}\`\n` : ''}`;

export const EXEMPLES = {
  site: {
    nom: 'mon-site',
    fichiers: {
      'index.html': `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <title>Mon site</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <h1>Bonjour !</h1>
  <p>Ma première page, dans DevStation IDE.</p>
  <script src="script.js"></script>
</body>
</html>
`,
      'style.css': `body {
  font-family: system-ui, sans-serif;
  margin: 2rem;
}
`,
      'script.js': `console.log('Bonjour depuis DevStation IDE');
`,
      'README.md': `# Mon site

Un petit projet d'exemple. Modifie-le, ou crée le tien.
`,
    },
  },

  javascript: {
    nom: 'exemple-javascript',
    fichiers: {
      'index.js': `// Un petit programme JavaScript.
function salut(nom) {
  return \`Bonjour \${nom} !\`;
}

const noms = ['Ada', 'Alan', 'Grace'];
for (const nom of noms) {
  console.log(salut(nom));
}
`,
      'README.md': lisezMoi('Exemple JavaScript', 'node index.js'),
    },
  },

  typescript: {
    nom: 'exemple-typescript',
    fichiers: {
      'index.ts': `// Un petit programme TypeScript : les types sont vérifiés avant de lancer.
interface Personne {
  nom: string;
  age: number;
}

function presenter(p: Personne): string {
  return \`\${p.nom} a \${p.age} ans\`;
}

const gens: Personne[] = [
  { nom: 'Ada', age: 36 },
  { nom: 'Alan', age: 41 },
];

for (const p of gens) {
  console.log(presenter(p));
}
`,
      'README.md': lisezMoi('Exemple TypeScript', 'npx tsx index.ts'),
    },
  },

  python: {
    nom: 'exemple-python',
    fichiers: {
      'main.py': `# Un petit programme Python.
def salut(nom):
    return f"Bonjour {nom} !"


def main():
    for nom in ["Ada", "Alan", "Grace"]:
        print(salut(nom))


if __name__ == "__main__":
    main()
`,
      'README.md': lisezMoi('Exemple Python', 'python3 main.py'),
    },
  },

  c: {
    nom: 'exemple-c',
    fichiers: {
      'main.c': `/* Un petit programme C. */
#include <stdio.h>

int main(void) {
    const char *noms[] = {"Ada", "Alan", "Grace"};
    for (int i = 0; i < 3; i++) {
        printf("Bonjour %s !\\n", noms[i]);
    }
    return 0;
}
`,
      'README.md': lisezMoi('Exemple C', 'gcc main.c -o salut && ./salut'),
    },
  },

  cpp: {
    nom: 'exemple-cpp',
    fichiers: {
      'main.cpp': `// Un petit programme C++.
#include <iostream>
#include <string>
#include <vector>

int main() {
    const std::vector<std::string> noms = {"Ada", "Alan", "Grace"};
    for (const auto& nom : noms) {
        std::cout << "Bonjour " << nom << " !" << std::endl;
    }
    return 0;
}
`,
      'README.md': lisezMoi('Exemple C++', 'g++ main.cpp -o salut && ./salut'),
    },
  },

  java: {
    nom: 'exemple-java',
    fichiers: {
      'Main.java': `// Un petit programme Java.
public class Main {
    static String salut(String nom) {
        return "Bonjour " + nom + " !";
    }

    public static void main(String[] args) {
        String[] noms = {"Ada", "Alan", "Grace"};
        for (String nom : noms) {
            System.out.println(salut(nom));
        }
    }
}
`,
      'README.md': lisezMoi('Exemple Java', 'java Main.java'),
    },
  },

  csharp: {
    nom: 'exemple-csharp',
    fichiers: {
      'Program.cs': `// Un petit programme C#.
using System;
using System.Collections.Generic;

class Program
{
    static string Salut(string nom)
    {
        return $"Bonjour {nom} !";
    }

    static void Main()
    {
        var noms = new List<string> { "Ada", "Alan", "Grace" };
        foreach (var nom in noms)
        {
            Console.WriteLine(Salut(nom));
        }
    }
}
`,
      'README.md': lisezMoi('Exemple C#', 'dotnet new console puis dotnet run'),
    },
  },

  go: {
    nom: 'exemple-go',
    fichiers: {
      // « \u0069mport » : la ligne ne doit pas commencer par le mot « import » dans ce fichier (le constructeur du fichier unique la prendrait pour un import de module).
      'main.go': `// Un petit programme Go.
package main

\u0069mport "fmt"

func salut(nom string) string {
	return fmt.Sprintf("Bonjour %s !", nom)
}

func main() {
	noms := []string{"Ada", "Alan", "Grace"}
	for _, nom := range noms {
		fmt.Println(salut(nom))
	}
}
`,
      'go.mod': `module exemple

go 1.22
`,
      'README.md': lisezMoi('Exemple Go', 'go run .'),
    },
  },

  rust: {
    nom: 'exemple-rust',
    fichiers: {
      'Cargo.toml': `[package]
name = "exemple"
version = "0.1.0"
edition = "2021"
`,
      'src/main.rs': `// Un petit programme Rust.
fn salut(nom: &str) -> String {
    format!("Bonjour {} !", nom)
}

fn main() {
    let noms = vec!["Ada", "Alan", "Grace"];
    for nom in &noms {
        println!("{}", salut(nom));
    }
}
`,
      'README.md': lisezMoi('Exemple Rust', 'cargo run'),
    },
  },

  php: {
    nom: 'exemple-php',
    fichiers: {
      'index.php': `<?php
// Un petit script PHP.
function salut(string $nom): string {
    return "Bonjour $nom !";
}

$noms = ['Ada', 'Alan', 'Grace'];
foreach ($noms as $nom) {
    echo salut($nom) . "\\n";
}
`,
      'README.md': lisezMoi('Exemple PHP', 'php index.php'),
    },
  },

  shell: {
    nom: 'exemple-shell',
    fichiers: {
      'salut.sh': `#!/usr/bin/env bash
# Un petit script bash.
salut() {
  echo "Bonjour $1 !"
}

noms=(Ada Alan Grace)
for nom in "\${noms[@]}"; do
  salut "$nom"
done
`,
      'README.md': lisezMoi('Exemple script shell', 'bash salut.sh'),
    },
  },
};

/** Crée un projet d'exemple (dans un dossier libre) et retourne son nom. */
export async function creerExemple(disque, id, nomLibre) {
  const exemple = EXEMPLES[id];
  const nom = nomLibre(disque, exemple.nom);
  for (const [fichier, texte] of Object.entries(exemple.fichiers)) await disque.ecrire(`/${nom}/${fichier}`, texte);
  return nom;
}
