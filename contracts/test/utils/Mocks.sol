// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

contract MockERC20 is ERC20 {
    constructor(string memory name_) ERC20(name_, name_) {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

/// @dev USDT-style: transfer returns nothing.
contract NoReturnToken {
    mapping(address => uint256) public balanceOf;

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function transfer(address to, uint256 amount) external {
        require(balanceOf[msg.sender] >= amount, "balance");
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
    }
}

/// @dev transfer returns false instead of reverting.
contract FalseReturnToken {
    mapping(address => uint256) public balanceOf;

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function transfer(address, uint256) external pure returns (bool) {
        return false;
    }
}

/// @dev balanceOf reverts.
contract BrokenBalanceToken {
    function balanceOf(address) external pure returns (uint256) {
        revert("broken");
    }

    function transfer(address, uint256) external pure returns (bool) {
        return true;
    }
}

/// @dev Burns all gas on transfer (models a malicious or very expensive token).
contract GasBurnerToken {
    mapping(address => uint256) public balanceOf;

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function transfer(address, uint256) external view returns (bool) {
        while (gasleft() > 0) {}
        return true;
    }
}

contract RejectingReceiver {
    receive() external payable {
        revert("no thanks");
    }
}

contract GasBurnerReceiver {
    receive() external payable {
        while (gasleft() > 0) {}
    }
}

interface IFuel {
    function withdrawFuel(uint256 amount, address payable to) external;
}

/// @dev Acts as the hot wallet and tries to re-enter withdrawFuel when it receives HYPE.
contract ReentrantHotWallet {
    IFuel public vault;
    bool public reentered;

    function setVault(address v) external {
        vault = IFuel(v);
    }

    function pull(uint256 amount) external {
        vault.withdrawFuel(amount, payable(address(this)));
    }

    receive() external payable {
        if (!reentered) {
            reentered = true;
            vault.withdrawFuel(msg.value, payable(address(this)));
        }
    }
}
