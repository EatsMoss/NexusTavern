{
  description = "NexusTavern";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.11";

  outputs = { nixpkgs, ... }:
    let
      system = "x86_64-linux";
      pkgs = nixpkgs.legacyPackages.${system};
      nodejs = pkgs.nodejs-slim_22;
      # Use npm 11 for strict script permissions with Node.js 22.
      npm = pkgs.nodejs-slim_24.npm;
      manifest = builtins.fromJSON (builtins.readFile ./package.json);
    in
    {
      devShells.${system}.default = pkgs.mkShellNoCC {
        packages = [ nodejs npm ];
      };

      packages.${system}.default = pkgs.buildNpmPackage {
        pname = manifest.name;
        inherit (manifest) version;
        inherit nodejs;

        src = pkgs.lib.fileset.toSource {
          root = ./.;
          fileset = pkgs.lib.fileset.unions [
            ./.npmrc
            ./package.json
            ./package-lock.json
            ./index.html
            ./vite.config.js
            ./public
            ./server
            ./src
          ];
        };

        npmDeps = pkgs.importNpmLock { npmRoot = ./.; };
        npmConfigHook = pkgs.importNpmLock.npmConfigHook;
        nativeBuildInputs = [ npm pkgs.makeWrapper ];

        # Keep data in the launch directory, outside the read-only store.
        postPatch = ''
          substituteInPlace server/utils/paths.js \
            --replace-fail "path.join(ROOT_DIR, 'data')" "path.resolve('data')"
        '';

        installPhase = ''
          runHook preInstall
          npm prune --omit=dev --offline --ignore-scripts --no-audit
          app="$out/lib/nexus-tavern"
          mkdir -p "$app" "$out/bin"
          cp -r dist server src node_modules package.json "$app/"
          makeWrapper ${nodejs}/bin/node "$out/bin/nexus-tavern" \
            --add-flags "$app/server/index.js" \
            --set-default NEXUSTAVERN_HOST 127.0.0.1
          runHook postInstall
        '';

        meta.mainProgram = "nexus-tavern";
      };
    };
}
