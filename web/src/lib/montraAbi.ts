// Montra's ABIs, cut down to what the Trade pages use. Generated from the files Montra publishes at
// montramarkets.xyz/docs/abis/<Contract>.json (fetched 2026-12-11); do not edit by hand.

export const montraRegistryAbi = [
  {
    type: "function",
    name: "get",
    inputs: [
      {
        name: "key",
        type: "bytes32",
      },
    ],
    outputs: [
      {
        name: "",
        type: "address",
      },
    ],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "isKnownHook",
    inputs: [
      {
        name: "",
        type: "address",
      },
    ],
    outputs: [
      {
        name: "",
        type: "bool",
      },
    ],
    stateMutability: "view",
  },
] as const;

export const montraLensAbi = [
  {
    type: "function",
    name: "tokenView",
    inputs: [
      {
        name: "token",
        type: "address",
      },
    ],
    outputs: [
      {
        name: "",
        type: "tuple",
        internalType: "struct LaunchLens.PoolView",
        components: [
          {
            name: "key",
            type: "tuple",
            internalType: "struct PoolKey",
            components: [
              {
                name: "currency0",
                type: "address",
              },
              {
                name: "currency1",
                type: "address",
              },
              {
                name: "fee",
                type: "uint24",
              },
              {
                name: "tickSpacing",
                type: "int24",
              },
              {
                name: "hooks",
                type: "address",
              },
            ],
          },
          {
            name: "config",
            type: "tuple",
            internalType: "struct LaunchHook.PoolConfig",
            components: [
              {
                name: "totalFeePips",
                type: "uint24",
              },
              {
                name: "lpFeePips",
                type: "uint24",
              },
              {
                name: "protocolFeePips",
                type: "uint24",
              },
              {
                name: "exists",
                type: "bool",
              },
              {
                name: "quoteIsCurrency0",
                type: "bool",
              },
              {
                name: "liquiditySealed",
                type: "bool",
              },
              {
                name: "seeded",
                type: "bool",
              },
              {
                name: "feeLocked",
                type: "bool",
              },
              {
                name: "earlyBuyFeeUntil",
                type: "uint40",
              },
              {
                name: "graduationTick",
                type: "int24",
              },
              {
                name: "lpLineTick",
                type: "int24",
              },
              {
                name: "stage",
                type: "uint8",
                internalType: "enum LaunchHook.Stage",
              },
              {
                name: "lpCrossedAt",
                type: "uint32",
              },
              {
                name: "lpHeldSeconds",
                type: "uint16",
              },
              {
                name: "totalFeeMinPips",
                type: "uint24",
              },
              {
                name: "totalFeeMaxPips",
                type: "uint24",
              },
              {
                name: "liquidityPolicy",
                type: "address",
              },
              {
                name: "seedTickLower",
                type: "int24",
              },
              {
                name: "seedTickUpper",
                type: "int24",
              },
              {
                name: "earlyBuyFeeStartPips",
                type: "uint24",
              },
              {
                name: "earlyBuyFeeWindow",
                type: "uint32",
              },
              {
                name: "seedLiquidity",
                type: "uint128",
              },
              {
                name: "recipient",
                type: "address",
              },
            ],
          },
          {
            name: "sqrtPriceX96",
            type: "uint160",
          },
          {
            name: "tick",
            type: "int24",
          },
          {
            name: "poolLpFee",
            type: "uint24",
          },
          {
            name: "activeLiquidity",
            type: "uint128",
          },
          {
            name: "totalFee",
            type: "uint24",
          },
          {
            name: "lpFee",
            type: "uint24",
          },
          {
            name: "protocolFee",
            type: "uint24",
          },
          {
            name: "creatorFee",
            type: "uint24",
          },
          {
            name: "effectiveTotalFee",
            type: "uint256",
          },
          {
            name: "buyFee",
            type: "uint24",
          },
          {
            name: "buyEffectiveTotalFee",
            type: "uint256",
          },
          {
            name: "coreProtocolFeeZeroForOne",
            type: "uint24",
          },
          {
            name: "coreProtocolFeeOneForZero",
            type: "uint24",
          },
          {
            name: "pendingCreator",
            type: "uint256",
          },
          {
            name: "tab",
            type: "uint256",
          },
          {
            name: "harvestableQuote",
            type: "uint256",
          },
          {
            name: "harvestableToken",
            type: "uint256",
          },
          {
            name: "pendingProtocol",
            type: "uint256",
          },
          {
            name: "graduationProgressBps",
            type: "uint256",
          },
          {
            name: "lpLineProgressBps",
            type: "uint256",
          },
          {
            name: "lpLineHeldSeconds",
            type: "uint256",
          },
          {
            name: "lpLineHoldSeconds",
            type: "uint256",
          },
        ],
      },
    ],
    stateMutability: "view",
  },
] as const;

export const montraRouterAbi = [
  {
    type: "error",
    name: "Expired",
    inputs: [
      {
        name: "deadline",
        type: "uint256",
      },
    ],
  },
  {
    type: "error",
    name: "IncorrectValue",
    inputs: [],
  },
  {
    type: "error",
    name: "InvalidRecipient",
    inputs: [],
  },
  {
    type: "error",
    name: "RefundFailed",
    inputs: [],
  },
  {
    type: "error",
    name: "SafeERC20FailedOperation",
    inputs: [
      {
        name: "token",
        type: "address",
      },
    ],
  },
  {
    type: "error",
    name: "TooLittleReceived",
    inputs: [
      {
        name: "amountOut",
        type: "uint256",
      },
      {
        name: "minAmountOut",
        type: "uint256",
      },
    ],
  },
  {
    type: "error",
    name: "UnexpectedRevert",
    inputs: [
      {
        name: "reason",
        type: "bytes",
      },
    ],
  },
  {
    type: "error",
    name: "ZeroAddress",
    inputs: [],
  },
  {
    type: "function",
    name: "quoteExactIn",
    inputs: [
      {
        name: "key",
        type: "tuple",
        internalType: "struct PoolKey",
        components: [
          {
            name: "currency0",
            type: "address",
          },
          {
            name: "currency1",
            type: "address",
          },
          {
            name: "fee",
            type: "uint24",
          },
          {
            name: "tickSpacing",
            type: "int24",
          },
          {
            name: "hooks",
            type: "address",
          },
        ],
      },
      {
        name: "zeroForOne",
        type: "bool",
      },
      {
        name: "amountIn",
        type: "uint128",
      },
    ],
    outputs: [
      {
        name: "",
        type: "uint256",
      },
    ],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "swapExactIn",
    inputs: [
      {
        name: "s",
        type: "tuple",
        internalType: "struct LaunchRouter.ExactIn",
        components: [
          {
            name: "key",
            type: "tuple",
            internalType: "struct PoolKey",
            components: [
              {
                name: "currency0",
                type: "address",
              },
              {
                name: "currency1",
                type: "address",
              },
              {
                name: "fee",
                type: "uint24",
              },
              {
                name: "tickSpacing",
                type: "int24",
              },
              {
                name: "hooks",
                type: "address",
              },
            ],
          },
          {
            name: "zeroForOne",
            type: "bool",
          },
          {
            name: "amountIn",
            type: "uint128",
          },
          {
            name: "minAmountOut",
            type: "uint128",
          },
          {
            name: "recipient",
            type: "address",
          },
          {
            name: "deadline",
            type: "uint256",
          },
        ],
      },
    ],
    outputs: [
      {
        name: "amountOut",
        type: "uint256",
      },
    ],
    stateMutability: "payable",
  },
] as const;

export const montraHookErrorsAbi = [
  {
    type: "error",
    name: "AlreadyRegistered",
    inputs: [],
  },
  {
    type: "error",
    name: "AlreadySeeded",
    inputs: [],
  },
  {
    type: "error",
    name: "AmountNotOwed",
    inputs: [
      {
        name: "requested",
        type: "uint256",
      },
      {
        name: "owed",
        type: "uint256",
      },
    ],
  },
  {
    type: "error",
    name: "DonationsLocked",
    inputs: [],
  },
  {
    type: "error",
    name: "FeeIsLocked",
    inputs: [],
  },
  {
    type: "error",
    name: "FeeOutOfBounds",
    inputs: [],
  },
  {
    type: "error",
    name: "InexactDebit",
    inputs: [
      {
        name: "debited",
        type: "uint256",
      },
      {
        name: "wanted",
        type: "uint256",
      },
    ],
  },
  {
    type: "error",
    name: "InexactRedemption",
    inputs: [
      {
        name: "expected",
        type: "uint256",
      },
    ],
  },
  {
    type: "error",
    name: "InsufficientSeedSupply",
    inputs: [
      {
        name: "required",
        type: "uint256",
      },
      {
        name: "held",
        type: "uint256",
      },
    ],
  },
  {
    type: "error",
    name: "InvalidFeeConfig",
    inputs: [],
  },
  {
    type: "error",
    name: "InvalidModule",
    inputs: [
      {
        name: "module",
        type: "address",
      },
    ],
  },
  {
    type: "error",
    name: "InvalidPoolKey",
    inputs: [],
  },
  {
    type: "error",
    name: "InvalidRecipient",
    inputs: [
      {
        name: "who",
        type: "address",
      },
    ],
  },
  {
    type: "error",
    name: "InvalidStartTick",
    inputs: [
      {
        name: "startTick",
        type: "int24",
      },
    ],
  },
  {
    type: "error",
    name: "InvalidTickSpacing",
    inputs: [
      {
        name: "tickSpacing",
        type: "int24",
      },
    ],
  },
  {
    type: "error",
    name: "InvalidVault",
    inputs: [
      {
        name: "vault",
        type: "address",
      },
    ],
  },
  {
    type: "error",
    name: "LiquidityRefused",
    inputs: [],
  },
  {
    type: "error",
    name: "LiquiditySealed",
    inputs: [],
  },
  {
    type: "error",
    name: "NativeTransferFailed",
    inputs: [],
  },
  {
    type: "error",
    name: "NotFactory",
    inputs: [],
  },
  {
    type: "error",
    name: "NotPoolManager",
    inputs: [],
  },
  {
    type: "error",
    name: "NotRecipient",
    inputs: [],
  },
  {
    type: "error",
    name: "OwnableInvalidOwner",
    inputs: [
      {
        name: "owner",
        type: "address",
      },
    ],
  },
  {
    type: "error",
    name: "OwnableUnauthorizedAccount",
    inputs: [
      {
        name: "account",
        type: "address",
      },
    ],
  },
  {
    type: "error",
    name: "OwnershipCannotBeRenounced",
    inputs: [],
  },
  {
    type: "error",
    name: "PartialFillRejected",
    inputs: [],
  },
  {
    type: "error",
    name: "PastOpening",
    inputs: [],
  },
  {
    type: "error",
    name: "PoolNotAtStartTick",
    inputs: [],
  },
  {
    type: "error",
    name: "PoolNotSeeded",
    inputs: [],
  },
  {
    type: "error",
    name: "ReentrancyGuardReentrantCall",
    inputs: [],
  },
  {
    type: "error",
    name: "SafeERC20FailedOperation",
    inputs: [
      {
        name: "token",
        type: "address",
      },
    ],
  },
  {
    type: "error",
    name: "SeedLiquidityAboveTickCap",
    inputs: [
      {
        name: "liquidity",
        type: "uint128",
      },
      {
        name: "cap",
        type: "uint128",
      },
    ],
  },
  {
    type: "error",
    name: "SeedLiquidityZero",
    inputs: [],
  },
  {
    type: "error",
    name: "SeedNotSingleSided",
    inputs: [],
  },
  {
    type: "error",
    name: "SelfPayment",
    inputs: [],
  },
  {
    type: "error",
    name: "UnknownPool",
    inputs: [],
  },
  {
    type: "error",
    name: "ZeroAddress",
    inputs: [],
  },
] as const;
